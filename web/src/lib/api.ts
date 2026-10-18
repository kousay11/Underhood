// UnderHood thin client — the browser talks ONLY to the backend service (dev proxy
// /diag -> :8011; the old /api /media /llm proxy entries and client-side pipeline are
// gone: the agent graph is the only diagnostic engine, PRD B / US23).
//
// The client never prompts, never orchestrates, never calls an LLM / retrieval / media
// endpoint directly: it uploads the wizard inputs (POST /diag/run), streams the graph's
// progress (SSE), answers the intake's interrupt in place (POST /diag/resume), and renders
// what the stream emits (report event -> urgency hero, For you / Mechanic views, PDF).

import { parseSse, type SseEvent } from "./sse";

export type Role = "llm" | "vlm";

export interface ModelInfo {
  model: string;
  capabilities: string[]; // e.g. ["vision"]
  source: string; // "env" | "local-server"
}
export interface RoleModels {
  default: string;
  allowed: ModelInfo[];
}
export type ModelsResponse = Record<Role, RoleModels>;

/** Backend rejected the request (4xx) — the message is the backend's detail (e.g. the
 *  allowed-models list on an unknown override; US13). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new ApiError(res.status, d.detail ?? `${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

/** GET /diag/models — the picker's source of truth (per-role allow-list + default). */
export const listModels = () => fetch("/diag/models").then((r) => json<ModelsResponse>(r));

/** POST /diag/models/default — persist a role's default; 400 detail surfaces the allowed list. */
export const setModelDefault = (role: Role, model: string) =>
  fetch("/diag/models/default", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ role, model }),
  }).then((r) => json<{ ok: boolean; role: string; default: string }>(r));

export const backendHealth = () => fetch("/diag/health").then((r) => json<Record<string, unknown>>(r));

/**
 * Consume one SSE stream (POST /diag/run or /diag/resume). Yields the parsed frames:
 * `node` (graph state update), `interrupt` (paused: answer with streamResume),
 * `report` (final), `error` (fatal). Throws ApiError on a 4xx before the stream starts.
 */
export async function* sseStream(url: string, form: FormData, signal?: AbortSignal): AsyncGenerator<SseEvent, void, unknown> {
  const res = await fetch(url, { method: "POST", body: form, signal });
  if (!res.ok) throw await apiErrorFrom(res);
  if (!res.body) throw new ApiError(0, "no response body");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const parsed = parseSse(buf);
    buf = parsed.rest;
    for (const e of parsed.events) yield e;
  }
}

async function apiErrorFrom(res: Response): Promise<ApiError> {
  const d = (await res.json().catch(() => ({}))) as { detail?: string };
  return new ApiError(res.status, d.detail ?? `${res.status} ${res.statusText}`);
}
