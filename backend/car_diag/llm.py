"""OpenAI-compatible chat model + robust JSON output for small local models.

Local servers don't all support tool-calling / json_schema, so we ask for JSON in the
prompt, extract it, validate with pydantic and retry once with the error message.
"""
import json
import re
from functools import lru_cache
from typing import Type, TypeVar

from langchain_core.messages import HumanMessage, SystemMessage
from langchain_openai import ChatOpenAI
from pydantic import BaseModel, ValidationError

from .config import settings
from .providers import Provider

T = TypeVar("T", bound=BaseModel)


@lru_cache
def _cached_llm(base_url: str, api_key: str, model: str, temperature: float) -> ChatOpenAI:
    return ChatOpenAI(base_url=base_url, api_key=api_key, model=model, temperature=temperature,
                      timeout=120, max_retries=2)


def get_llm(temperature: float | None = None, provider: Provider | None = None) -> ChatOpenAI:
    """The run's text LLM: the per-run provider (validated at the service boundary) or the
    env default."""
    temp = settings.llm_temperature if temperature is None else temperature
    if provider is None:
        return _cached_llm(settings.llm_base_url, settings.llm_api_key, settings.llm_model, temp)
    return _cached_llm(provider.base_url, str(provider.api_key), provider.model, temp)


def _extract_json(text: str) -> str:
    text = re.sub(r"<think>.*?</think>", "", text, flags=re.S)          # reasoning models
    m = re.search(r"```(?:json)?\s*(.*?)```", text, flags=re.S)
    if m:
        return m.group(1).strip()
    starts = [i for i in (text.find("{"), text.find("[")) if i >= 0]
    if not starts:
        raise ValueError("no JSON found in model output")
    s = min(starts)
    e = max(text.rfind("}"), text.rfind("]"))
    return text[s:e + 1]


def ask_json(system: str, user: str, schema: Type[T], retries: int = 1,
             provider: Provider | None = None) -> T:
    """Call the LLM and return a validated pydantic object."""
    llm = get_llm(provider=provider)
    schema_hint = json.dumps(schema.model_json_schema(), ensure_ascii=False)
    msgs = [SystemMessage(system + "\n\nReply with ONE JSON object matching this JSON schema, "
                                   "no prose:\n" + schema_hint),
            HumanMessage(user)]
    last_err = None
    for _ in range(retries + 1):
        out = llm.invoke(msgs).content
        try:
            return schema.model_validate_json(_extract_json(out))
        except (ValueError, ValidationError) as e:
            last_err = e
            msgs += [HumanMessage(f"Your JSON was invalid: {str(e)[:500]}. Return corrected JSON only.")]
    raise RuntimeError(f"LLM did not return valid JSON: {last_err}")
