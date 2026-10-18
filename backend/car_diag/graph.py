"""LangGraph wiring:  intake -> (vision || audio) -> diagnostic -> critic -> writer."""
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.checkpoint.serde.jsonplus import JsonPlusSerializer
from langgraph.graph import END, START, StateGraph

from .agents.critic import critic_node
from .agents.diagnostic import diagnostic_node
from .agents.intake import intake_node, route_branches
from .agents.perception import audio_node, vision_node
from .agents.writer import writer_node
from .state import AudioResult, DiagState, Evidence, Hypothesis, Vehicle, WarningLight

# our state types, registered with the checkpointer's serde. An explicit allowlist changes
# unlisted types from "warn + allow" to a hard policy per path: the msgpack path BLOCKS them,
# the JSON path demotes them to a plain dict (with a warning) — attribute access on such a
# value would die at runtime, so every state.py pydantic type must stay listed here.
# (Per-(module, class) keys for the msgpack path; module prefix for the JSON path.)
_STATE_TYPES = [("car_diag.state", cls.__name__)
                for cls in (Vehicle, WarningLight, AudioResult, Evidence, Hypothesis)]


def default_checkpointer() -> InMemorySaver:
    """The in-memory checkpointer with our own state types registered: resume deserializes
    Vehicle/WarningLight/Hypothesis/... from the checkpoint."""
    return InMemorySaver(serde=JsonPlusSerializer(allowed_json_modules=[("car_diag.state",)],
                                                   allowed_msgpack_modules=list(_STATE_TYPES)))


def build_graph(checkpointer=None):
    g = StateGraph(DiagState)
    g.add_node("intake", intake_node)
    g.add_node("vision", vision_node)
    g.add_node("audio", audio_node)
    g.add_node("diagnostic", diagnostic_node)
    g.add_node("critic", critic_node)
    g.add_node("writer", writer_node)

    g.add_edge(START, "intake")
    g.add_conditional_edges("intake", route_branches, ["vision", "audio"])   # fan-out (parallel)
    g.add_edge(["vision", "audio"], "diagnostic")                            # join: waits for both
    g.add_edge("diagnostic", "critic")
    g.add_edge("critic", "writer")
    g.add_edge("writer", END)
    # a checkpointer is required for interrupt() (intake asking for missing info)
    return g.compile(checkpointer=checkpointer or default_checkpointer())


graph = build_graph()
