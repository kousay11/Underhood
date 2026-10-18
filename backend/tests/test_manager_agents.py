"""U-04: the agents obtain all models through the manager's handles — no direct model
construction left in agent code. Fake handles only: no real weights, no torch loads."""
from pathlib import Path
from types import SimpleNamespace

from PIL import Image

from car_diag.models import ModelManager
from car_diag.state import DiagState, Evidence, Hypothesis, Vehicle, WarningLight
from conftest import HandleAdapter


# ------------------------------------------------------------------ critic

class FakeJudge:
    kind = "d1"

    def __init__(self):
        self.requests = []

    def batch(self, reqs):
        self.requests.append(reqs)
        return [{"supported": {"noul": 0.9}}] * (len(reqs) - 1) + \
               [{"urgency": {"choice": "soon", "probabilities": {"stop": 0.9}}}]


def _critic_state() -> DiagState:
    return {
        "vehicle": Vehicle(make="Peugeot", model="208", year=2019),
        "lights": [WarningLight(code="Oil", name="Low Engine Oil Warning Light", colour="red",
                                confidence=0.9, system="lubrication")],
        "evidence": [Evidence(id="S1", text="huile moteur, niveau d'huile bas", source="manual (p.3)")],
        "hypotheses": [Hypothesis(cause="low oil level", system="lubrication", confidence=0.8,
                                  rationale="le manuel lie ce voyant au niveau d'huile",
                                  source_ids=["S1"])],
    }


def patch_critic(monkeypatch, judge):
    """Manager with a fake judge + the /light seam pinned to the corpus' red-oil rule
    (the tests must not reach the live retrieval service)."""
    import car_diag.agents.critic as critic_mod

    adapter = HandleAdapter("critic", judge, heavy=True)
    m = ModelManager({"critic": adapter})
    monkeypatch.setattr(critic_mod, "manager", m)
    monkeypatch.setattr(critic_mod, "light_lookup",
                        lambda name=None, colour=None: {"light": {"id": "oil_pressure",
                                                                  "urgency": "stop",
                                                                  "why": "Loss of lubrication."},
                                                        "colour_rule": {"urgency": "stop"}})
    return m, adapter


def test_critic_node_uses_the_manager_handle(monkeypatch):
    import car_diag.agents.critic as critic_mod

    judge = FakeJudge()
    patch_critic(monkeypatch, judge)

    out = critic_mod.critic_node(_critic_state())

    assert len(judge.requests) == 1                          # the node never builds a judge itself
    assert out["hypotheses"][0].support_score == 0.9
    assert out["hypotheses"][0].supported is True
    assert out["urgency"] == "stop"                          # red light rule still wins
    assert any("critic[d1]" in t for t in out["trace"])


def test_critic_node_second_run_does_not_reload(monkeypatch):
    import car_diag.agents.critic as critic_mod

    judge = FakeJudge()
    _, adapter = patch_critic(monkeypatch, judge)

    critic_mod.critic_node(_critic_state())
    critic_mod.critic_node(_critic_state())
    assert adapter.loads == 1                            # the handle is cached in the manager


def test_critic_adapter_falls_back_to_lexical_without_weights(monkeypatch):
    import json

    import car_diag.models as models

    def boom(name, device):
        raise RuntimeError("no d1 on this machine")

    monkeypatch.setattr(models, "D1Judge", boom)
    h = models.CriticAdapter().load()
    assert h.heavy is False and h.obj.kind == "lexical"

    # the critic node's real packed request format: JSON-string context + question map
    # (regression: the fallback once branched on the context being a dict and answered
    # every support question with an urgency answer)
    st = {"claimed_cause": "low oil", "rationale": "huile", "evidence": ["niveau d'huile bas"]}
    answers = h.obj.batch([(json.dumps(st), {"supported": {}}),
                           ("observations text", {"urgency": {}})])
    assert answers[0]["supported"]["noul"] == 1.0            # "huile" (only >=4-letter word) is present
    assert answers[1]["urgency"]["choice"] == "soon"


# ------------------------------------------------------------------ vision

class _List:
    def __init__(self, v):
        self.v = v

    def tolist(self):
        return self.v


class FakeYolo:
    def predict(self, path, imgsz=None, conf=None, verbose=False):
        return [SimpleNamespace(boxes=SimpleNamespace(
            cls=_List([6]), conf=_List([0.9]), xyxy=_List([[20.0, 20.0, 120.0, 120.0]])))]


def test_detect_yolo_uses_the_manager_handle(tmp_path, monkeypatch):
    import car_diag.perception.vision as vision

    img = tmp_path / "dash.jpg"
    Image.new("RGB", (220, 220), (200, 30, 30)).save(img)    # solid red -> measured colour "red"

    adapter = HandleAdapter("yolo", FakeYolo())
    m = ModelManager({"yolo": adapter})
    monkeypatch.setattr(vision, "manager", m)

    lights = vision.detect_yolo(str(img))
    assert len(lights) == 1
    assert lights[0].code == "Oil" and lights[0].colour == "red"
    assert lights[0].confidence == 0.9
    assert adapter.loads == 1


class FakeChat:
    def invoke(self, msgs):
        return SimpleNamespace(content='{"lights": [{"code": "Oil", "colour": "red", "confidence": 0.9}]}')


def test_detect_vlm_uses_the_manager_handle(tmp_path, monkeypatch):
    import car_diag.perception.vision as vision

    img = tmp_path / "dash.jpg"
    Image.new("RGB", (10, 10), (0, 0, 0)).save(img)

    adapter = HandleAdapter("vlm", FakeChat(), heavy=False)
    m = ModelManager({"vlm": adapter})
    monkeypatch.setattr(vision, "manager", m)

    lights = vision.detect_vlm(str(img))
    assert lights[0].code == "Oil" and lights[0].colour == "red"
    assert adapter.loads == 1


def test_detect_vlm_uses_the_run_provider(tmp_path, monkeypatch):
    """U-06/AC5 (vlm role positive path): the run's effective VLM provider reaches the
    external handle — provider.model/base_url, not the env default."""
    import car_diag.perception.vision as vision
    from car_diag.providers import Provider

    img = tmp_path / "dash.jpg"
    Image.new("RGB", (10, 10), (0, 0, 0)).save(img)

    adapter = HandleAdapter("vlm", FakeChat(), heavy=False)
    m = ModelManager({"vlm": adapter})
    seen = {}
    def _capturing(provider=None):
        seen["provider"] = provider
        return FakeChat()
    m.vlm_handle = _capturing
    monkeypatch.setattr(vision, "manager", m)

    p = Provider(model="minicpm-v-4.7-1b", base_url="http://hosted:9999/v1", api_key="k-vlm",
                 capabilities=("vision",), source="override")
    lights = vision.detect_vlm(str(img), p)
    assert seen["provider"] is p
    assert p.model == "minicpm-v-4.7-1b" and p.base_url == "http://hosted:9999/v1"
    assert lights[0].code == "Oil"   # the detection itself still flows through the handle


# ------------------------------------------------------------------ the lock

FORBIDDEN = ("from_pretrained", "AutoFeatureExtractor", "AutoModel", "YOLO(", "SentenceTransformer")


def test_no_direct_model_construction_outside_the_manager():
    """Agents and perception never construct models themselves; car_diag.models is the only
    place that does (device/dtype selection + eviction live with the manager)."""
    import car_diag
    root = Path(car_diag.__file__).parent
    files = sorted(root.glob("agents/*.py")) + sorted(root.glob("perception/*.py"))
    assert files
    for path in files:
        src = path.read_text(encoding="utf-8")
        for pat in FORBIDDEN:
            assert pat not in src, f"{path.name} builds models directly ({pat}); use models.manager"
