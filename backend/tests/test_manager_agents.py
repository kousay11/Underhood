"""U-04: the agents obtain all models through the manager's handles — no direct model
construction left in agent code. Fake handles only: no real weights, no torch loads."""
from pathlib import Path
from types import SimpleNamespace

from PIL import Image

from car_diag.models import ModelHandle, ModelManager
from car_diag.state import Evidence, Hypothesis, Vehicle, WarningLight


class HandleAdapter:
    def __init__(self, name, obj, heavy=False):
        self.name, self.obj, self.heavy = name, obj, heavy
        self.loads, self.unloads = 0, 0

    def load(self):
        self.loads += 1
        return ModelHandle(self.obj, heavy=self.heavy, device="cpu")

    def unload(self, handle):
        self.unloads += 1


# ------------------------------------------------------------------ critic

class FakeJudge:
    kind = "d1"

    def __init__(self):
        self.requests = []

    def batch(self, reqs):
        self.requests.append(reqs)
        return [{"supported": {"noul": 0.9}}] * (len(reqs) - 1) + \
               [{"urgency": {"choice": "soon", "probabilities": {"stop": 0.9}}}]


def _critic_state():
    return {
        "vehicle": Vehicle(make="Peugeot", model="208", year=2019),
        "lights": [WarningLight(code="Oil", name="Low Engine Oil Warning Light", colour="red",
                                confidence=0.9, system="lubrication")],
        "evidence": [Evidence(id="S1", text="huile moteur, niveau d'huile bas", source="manual (p.3)")],
        "hypotheses": [Hypothesis(cause="low oil level", system="lubrication", confidence=0.8,
                                  rationale="le manuel lie ce voyant au niveau d'huile",
                                  source_ids=["S1"])],
    }


def test_critic_node_uses_the_manager_handle(monkeypatch):
    import car_diag.agents.critic as critic_mod

    judge = FakeJudge()
    m = ModelManager({"critic": HandleAdapter("critic", judge, heavy=True)})
    monkeypatch.setattr(critic_mod, "manager", m)

    out = critic_mod.critic_node(_critic_state())

    assert len(judge.requests) == 1                          # the node never builds a judge itself
    assert m._adapters["critic"].loads == 1
    assert out["hypotheses"][0].support_score == 0.9
    assert out["hypotheses"][0].supported is True
    assert out["urgency"] == "stop"                          # red light hard rule still wins
    assert any("critic[d1]" in t for t in out["trace"])


def test_critic_node_second_run_does_not_reload(monkeypatch):
    import car_diag.agents.critic as critic_mod

    judge = FakeJudge()
    m = ModelManager({"critic": HandleAdapter("critic", judge, heavy=True)})
    monkeypatch.setattr(critic_mod, "manager", m)

    critic_mod.critic_node(_critic_state())
    critic_mod.critic_node(_critic_state())
    assert m._adapters["critic"].loads == 1                  # the handle is cached in the manager


def test_critic_adapter_falls_back_to_lexical_without_weights(monkeypatch):
    import car_diag.models as models

    def boom(name, device):
        raise RuntimeError("no d1 on this machine")

    monkeypatch.setattr(models, "D1Judge", boom)
    h = models.CriticAdapter().load()
    assert h.heavy is False and h.obj.kind == "lexical"

    answers = h.obj.batch([(
        {"claimed_cause": "low oil", "rationale": "huile", "evidence": ["niveau d'huile bas"]},
        {"supported": {}},
    ), ("observations text", {"urgency": {}})])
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

    m = ModelManager({"yolo": HandleAdapter("yolo", FakeYolo())})
    monkeypatch.setattr(vision, "manager", m)

    lights = vision.detect_yolo(str(img))
    assert len(lights) == 1
    assert lights[0].code == "Oil" and lights[0].colour == "red"
    assert lights[0].confidence == 0.9
    assert m._adapters["yolo"].loads == 1


class FakeChat:
    def invoke(self, msgs):
        return SimpleNamespace(content='{"lights": [{"code": "Oil", "colour": "red", "confidence": 0.9}]}')


def test_detect_vlm_uses_the_manager_handle(tmp_path, monkeypatch):
    import car_diag.perception.vision as vision

    img = tmp_path / "dash.jpg"
    Image.new("RGB", (10, 10), (0, 0, 0)).save(img)

    m = ModelManager({"vlm": HandleAdapter("vlm", FakeChat(), heavy=False)})
    monkeypatch.setattr(vision, "manager", m)

    lights = vision.detect_vlm(str(img))
    assert lights[0].code == "Oil" and lights[0].colour == "red"
    assert m._adapters["vlm"].loads == 1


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
