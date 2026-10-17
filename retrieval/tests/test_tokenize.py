"""Pure tokenisation tests (no GPU, no Qdrant): aux rule, -s exception list, 32-bit token IDs."""
import random

import retrieval


def test_aux_rule_strips_x():
    assert retrieval.tokens("niveaux") == ["niveau"]
    assert retrieval.tokens("bateaux") == ["bateau"]
    assert retrieval.tokens("niveau") == ["niveau"]


def test_s_ending_base_forms_are_not_depluralised():
    # base forms ending in 's' must survive de-pluralisation (E2), index and query alike
    assert retrieval.tokens("chassis") == ["chassis"]
    assert retrieval.tokens("tapis") == ["tapis"]


def test_regular_plurals_still_depluralised():
    assert retrieval.tokens("pneus") == ["pneu"]
    assert retrieval.tokens("temoins") == ["temoin"]
    assert retrieval.tokens("ss") == ["ss"]
    assert retrieval.tokens("pass") == ["pass"]  # 4 chars, rule does not fire


def _vocab(n):
    random.seed(42)
    return [f"tok{i:06d}" for i in range(n)]


def test_tid_uses_full_32bit_space():
    ids = [retrieval.tid(t) for t in _vocab(100_000)]
    assert all(0 <= i < 2**32 for i in ids)
    assert max(ids) >= 2**31  # upper half of the 32-bit space is reachable


def test_tid_collision_behaviour_large_vocab():
    toks = _vocab(100_000)
    ids = {retrieval.tid(t) for t in toks}
    # birthday collisions at 32 bits for 100k tokens: ~1.2 expected, so few must be lost
    assert len(ids) >= 100_000 - 10
