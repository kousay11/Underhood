// Typed client for the Garage Augmenté retrieval API (embed_api.py, proxied /api -> :8010)
// and the local LLM (llama-swap, proxied /llm -> :8080/v1 with key injected by the dev proxy).

export interface Citation {
  doc_id?: string;
  make?: string;
  model?: string;
  year_min?: number;
  year_max?: number;
  page?: number;
  source_type?: string;
  source_url?: string;
  file?: string;
  language?: string;
}

export interface SearchHit {
  score: number;
  rerank_score: number | null;
  filter_level: string | null;
  text: string;
  header: string;
  doc_type: string[] | string | null;
  color: string | null;
  citation: Citation | null;
}

export interface DtcRecord {
  code: string;
  found: boolean;
  category?: string;
  title?: string;
  description?: string;
  common_causes?: { cause: string; likelihood?: string }[];
  symptoms?: string[];
  flags?: Record<string, unknown>;
  repair?: { difficulty?: string; cost?: string; hours?: string };
  related_codes?: string[];
  source?: string;
}

export interface SearchResponse {
  results: SearchHit[];
  dtc: DtcRecord[];
  expansion_terms?: string[];
  filter_used: string | null;
  vehicle?: { make_key: string | null; model_key: string | null } | null;
  rerank_query?: string | null;
  rerank_applied?: boolean;
  ms?: number;
  modules?: Record<string, unknown>;
}

export interface LightRule {
  light?: {
    names?: string[];
    colour?: string;
    urgency?: "stop" | "soon" | "info";
    message_fr?: string;
    message_en?: string;
    checks?: string[];
  };
  colour_rule?: {
    colour: string;
    urgency: "stop" | "soon" | "info";
    message_fr?: string;
    message_en?: string;
  };
}

async function j<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

/**
 * Best-effort repair of double-encoded UTF-8 ("systÃ¨me" -> "système", "lâ€™avertisseur" ->
 * "l'avertisseur") present in parts of the indexed corpus. The corpus was double-encoded via
 * Windows-1252, so the reverse map covers its 0x80-0x9F specials. Segments are decoded
 * independently (fatal UTF-8): clean French text fails the decode and is returned unchanged,
 * and characters not representable in Windows-1252 act as segment boundaries.
 */
const W1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x201c: 0x93, 0x201d: 0x94,
  0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99,
  0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x0178: 0x9e,
};

function fixMojibake(s: string): string {
  if (!/Ã|Â|Å|â/.test(s)) return s;
  const dec = new TextDecoder("utf-8", { fatal: true });
  const out: string[] = [];
  let seg = "";
  const flush = () => {
    if (!seg) return;
    // Re-encode: chars < 0x100 are the original bytes, W1252 specials map back to 0x80-0x9F.
    // A continuation byte (0x80-0xBF) completes an open sequence, or is re-encoded as its own
    // C2 xx UTF-8 pair when standalone (the corpus contains raw NBSPs in 0x80-0xBF).
    const bytes: number[] = [];
    let need = 0;
    for (let i = 0; i < seg.length; i++) {
      const c = seg.charCodeAt(i);
      const b = c < 0x100 ? c : W1252[c];
      if (b === undefined) return out.push(seg), (seg = ""), void 0; // unrepresentable: keep verbatim
      if (b < 0x80) {
        bytes.push(b);
        need = 0;
      } else if (b >= 0xc2 && b <= 0xdf) {
        bytes.push(b);
        need = 1;
      } else if (b >= 0xe0 && b <= 0xef) {
        bytes.push(b);
        need = 2;
      } else if (b >= 0xf0 && b <= 0xf4) {
        bytes.push(b);
        need = 3;
      } else if (need > 0) {
        bytes.push(b);
        need--;
      } else {
        bytes.push(0xc2, b);
      }
    }
    try {
      out.push(dec.decode(new Uint8Array(bytes)));
      seg = "";
    } catch {
      // dangling lead byte (e.g. a clean accented char): keep the segment verbatim
      out.push(seg);
      seg = "";
    }
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\n") {
      flush();
      out.push(ch);
    } else {
      const c = ch.charCodeAt(0);
      if (c > 0xff && W1252[c] === undefined) {
        flush();
        out.push(ch);
      } else {
        seg += ch;
      }
    }
  }
  flush();
  return out.join("");
}

function fixHit(h: SearchHit): SearchHit {
  return {
    ...h,
    text: fixMojibake(h.text),
    header: h.header ? fixMojibake(h.header) : h.header,
  };
}

export function search(body: {
  query: string;
  queries?: string[];
  make?: string;
  model?: string;
  year?: number | null;
  doc_types?: string[];
  limit?: number;
}): Promise<SearchResponse> {
  return fetch("/api/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, limit: body.limit ?? 5 }),
  })
    .then((r) => j<SearchResponse>(r))
    .then((d) => ({ ...d, results: d.results.map(fixHit) }));
}

export function light(name: string, colour?: string): Promise<LightRule> {
  const p = new URLSearchParams();
  if (name) p.set("name", name);
  if (colour) p.set("colour", colour);
  return fetch(`/api/light?${p.toString()}`).then((r) => j<LightRule>(r));
}

export function dtc(code: string): Promise<DtcRecord> {
  return fetch(`/api/dtc/${encodeURIComponent(code)}`)
    .then((r) => j<DtcRecord>(r))
    .then((d) => ({
      ...d,
      title: d.title ? fixMojibake(d.title) : d.title,
      description: d.description ? fixMojibake(d.description) : d.description,
      common_causes: d.common_causes?.map((c) => ({ ...c, cause: fixMojibake(c.cause) })),
      symptoms: d.symptoms?.map(fixMojibake),
    }));
}

// llama-swap local model. "qwen3.5-9b-thinking" IS vision-capable (its start script loads
// --mmproj) and can serve as the local VLM; the small local VLM "minicpm-v-4.7-1b"
// (openbmb/MiniCPM-V-4.7-1B, GGUF + mmproj) is registered too (U-06). The VLM stays an
// optional cross-check over the fast YOLO detector, so image inputs are normally classified
// by the perception models (AST audio / YOLO vision) and passed to the LLM as text.
export interface AudioLabel {
  ok: boolean;
  label: string;
  confidence: number;
  top3: { label: string; confidence: number }[];
  is_abnormal: boolean;
  system: string;
  description: string;
}

export interface DetectedLight {
  code: string;
  name: string;
  colour: string;
  confidence: number;
  system?: string;
}

async function upload<T>(url: string, file: Blob, name: string): Promise<T> {
  const fd = new FormData();
  fd.append("file", file, name);
  const res = await fetch(url, { method: "POST", body: fd });
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { detail?: string };
    throw new Error(d.detail ?? `${res.status}`);
  }
  return (await res.json()) as T;
}

export const perceiveAudio = (file: Blob, name = "clip.wav") =>
  upload<AudioLabel>("/media/audio", file, name);

export const perceiveImage = (file: Blob, name = "dash.jpg") =>
  upload<{ ok: boolean; lights: DetectedLight[] }>("/media/image", file, name);

export const LLM_MODEL = "qwen3.5-9b-thinking";

export async function llm(
  system: string,
  user: string,
  opts: { temperature?: number; maxTokens?: number } = {},
): Promise<string> {
  const res = await fetch("/llm/chat/completions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: LLM_MODEL,
      temperature: opts.temperature ?? 0.1,
      max_tokens: opts.maxTokens ?? 900,
      // llama-swap: disable the Qwen thinking chain (it otherwise eats the whole max_tokens budget)
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM ${res.status}`);
  const d = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = d.choices?.[0]?.message?.content?.trim();
  if (!content) throw new Error("LLM empty response");
  return content;
}
