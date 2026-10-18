"""Chat LLM access through any OpenAI-compatible server (Ollama, vLLM, llama.cpp, LM Studio, ...).

Every call goes through `chat_json`, which asks for JSON, repairs the usual local-model slips
(code fences, <think> blocks, prose around the object), validates it with a pydantic schema and
retries once with the error. Callers always get (data, error): on failure they use their own
deterministic fallback, so the graph never stops because of the LLM.
"""
from __future__ import annotations

import base64
import json
import logging
import re
import threading
from pathlib import Path

from pydantic import BaseModel, ValidationError

from .config import settings

log = logging.getLogger("garage.llm")
_lock = threading.Lock()
_clients: dict = {}
_override = None          # tests: set_override(fn(role, system, user, images) -> str)


def set_override(fn):
    global _override
    _override = fn


def available(role: str) -> bool:
    return _override is not None or bool(settings.role(role)["base_url"])


def extra_body(base_url: str):
    """Server-specific switches for thinking models (MiniCPM5, Ling 3.1, Qwen3...): JSON steps want no thinking."""
    if settings.llm_extra_body:
        return json.loads(settings.llm_extra_body)
    r = (settings.llm_reasoning or "").lower()
    if not r:
        return None
    url = (base_url or "").lower()
    if "openrouter.ai" in url:
        return {"reasoning": {"enabled": False}} if r == "off" else {"reasoning": {"effort": r, "exclude": True}}
    if ":11434" in url or "ollama" in url:
        return {"think": r != "off"}
    # vLLM / SGLang / llama.cpp server: the chat template switch used by MiniCPM5 and Qwen3
    return {"chat_template_kwargs": {"enable_thinking": r != "off"}}


def _headers(base_url: str):
    """OpenRouter attribution headers (optional, harmless)."""
    if "openrouter.ai" in (base_url or ""):
        return {"HTTP-Referer": "https://github.com/garage-augmente", "X-Title": "Garage Augmente"}
    return None


def _client(role: str, json_mode: bool):
    cfg = settings.role(role)
    key = (cfg["base_url"], cfg["model"], json_mode)
    with _lock:
        if key not in _clients:
            from langchain_openai import ChatOpenAI
            kw = {}
            body = extra_body(cfg["base_url"])
            if body:
                kw["extra_body"] = body
            if _headers(cfg["base_url"]):
                kw["default_headers"] = _headers(cfg["base_url"])
            llm = ChatOpenAI(base_url=cfg["base_url"], model=cfg["model"], api_key=cfg["api_key"],
                             temperature=settings.llm_temperature, timeout=settings.llm_timeout,
                             max_tokens=settings.llm_max_tokens, max_retries=1, **kw)
            if json_mode:
                llm = llm.bind(response_format={"type": "json_object"})
            _clients[key] = llm
        return _clients[key]


def image_part(path_or_bytes, mime="image/jpeg"):
    data = Path(path_or_bytes).read_bytes() if isinstance(path_or_bytes, (str, Path)) else path_or_bytes
    return {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{base64.b64encode(data).decode()}"}}


def complete(role: str, system: str, user: str, images=None, json_mode=None) -> str:
    """Raw completion text. `images`: list of image parts from `image_part`."""
    if _override is not None:
        return _override(role, system, user, images)
    from langchain_core.messages import HumanMessage, SystemMessage
    json_mode = settings.llm_json_mode if json_mode is None else json_mode
    content = [{"type": "text", "text": user}] + list(images) if images else user
    msgs = [SystemMessage(content=system), HumanMessage(content=content)]
    try:
        return _client(role, json_mode).invoke(msgs).content
    except Exception as e:   # some servers reject response_format: retry once without it
        if json_mode and "response_format" in str(e):
            log.warning("%s: server rejected JSON mode, retrying without it", role)
            return _client(role, False).invoke(msgs).content
        raise


_THINK = re.compile(r"<think>.*?</think>", re.S | re.I)
_FENCE = re.compile(r"```(?:json)?\s*(.*?)```", re.S | re.I)


def extract_json(text: str):
    """First JSON object in a model reply (tolerates fences, reasoning blocks and trailing prose)."""
    if text is None:
        raise ValueError("empty reply")
    t = _THINK.sub("", text).strip()
    m = _FENCE.search(t)
    if m:
        t = m.group(1).strip()
    try:
        return json.loads(t)
    except json.JSONDecodeError:
        pass
    start = t.find("{")
    while start != -1:
        depth, in_str, esc = 0, False, False
        for i in range(start, len(t)):
            c = t[i]
            if in_str:
                esc = (c == "\\") and not esc
                if c == '"' and not esc:
                    in_str = False
                continue
            if c == '"':
                in_str = True
            elif c == "{":
                depth += 1
            elif c == "}":
                depth -= 1
                if depth == 0:
                    candidate = t[start:i + 1]
                    try:
                        return json.loads(candidate)
                    except json.JSONDecodeError:
                        # common slip: trailing commas
                        try:
                            return json.loads(re.sub(r",\s*([}\]])", r"\1", candidate))
                        except json.JSONDecodeError:
                            break
        start = t.find("{", start + 1)
    raise ValueError("no JSON object in reply: " + t[:200])


def chat_json(role: str, system: str, user: str, schema: type[BaseModel] | None = None, images=None,
              retries: int = 1):
    """(dict, None) on success, (None, error message) when the LLM is unavailable or keeps failing."""
    if not available(role):
        return None, f"{role}: no LLM configured"
    prompt, last_err = user, None
    for attempt in range(retries + 1):
        try:
            raw = complete(role, system, prompt, images=images)
            data = extract_json(raw)
            if schema is not None:
                data = schema.model_validate(data).model_dump()
            return data, None
        except (ValueError, ValidationError) as e:
            last_err = f"{role}: invalid JSON ({str(e)[:300]})"
            prompt = (user + "\n\nYour previous reply was not valid. Error: " + str(e)[:300] +
                      "\nReply again with ONLY the JSON object.")
        except Exception as e:   # connection errors, timeouts: do not retry, fall back
            return None, f"{role}: LLM call failed ({type(e).__name__}: {str(e)[:200]})"
        log.warning("%s attempt %d failed: %s", role, attempt + 1, last_err)
    return None, last_err
