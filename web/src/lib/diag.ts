// Wizard input -> the multipart contract of POST /diag/run and POST /diag/resume
// (backend/server.py). Pure + DOM/Blob-free except FormData/File, which Node
// >= 18 and the browser both provide — so this is unit-testable.

export interface DiagInput {
  make: string; // "" = unknown
  model: string; // "" = unknown
  year: string; // "" or "2018"
  mileage: string; // "" or "85000"
  symptoms: string; // free text (FR / EN / derja)
  flashing: boolean; // "a light is flashing" toggle (intake escalates it via the hard rules)
  dtcCodes: string[]; // OBD-II codes, several allowed
  measureOff: string; // engine-off battery voltage, "" or "12.1"
  measureRun: string; // engine-running battery voltage, "" or "13.1"
  lightCodes: string[]; // tap-the-lights codes (e.g. "CheckEng")
  audioContext: "" | "idle" | "start-up" | "braking";
  photo?: File | null;
  audio?: Blob | null;
  audioName?: string;
}

export interface RunOptions {
  language: string; // "fr" | "en"
  lightLabel: (code: string) => string; // code -> "Name (colour)" for the free-text line
  llmModel?: string; // per-conversation override (backend validates against the allow-list)
  vlmModel?: string;
}

export interface ResumeAnswer {
  vehicleText?: string;
  symptoms?: string;
  dtcCodes?: string[];
  image?: File | null;
  audio?: Blob | null;
  audioName?: string;
}

const IMG_EXT = [".jpg", ".jpeg", ".png", ".webp", ".bmp"];
// the backend's AUDIO_EXT (intake.py) — keep in sync: .webm is NOT allowed (libsndfile
// cannot decode it), so the wizard re-encodes recordings to .wav before upload (lib/wav.ts)
const AUDIO_EXT = [".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac", ".opus"];

export function vehicleText(d: DiagInput): string {
  const core = [d.make, d.model, d.year].map((s) => s.trim()).filter(Boolean).join(" ");
  return d.mileage.trim() ? `${core}, ${d.mileage.trim()} km` : core;
}

export function composedSymptoms(d: DiagInput, lightLabel: (code: string) => string): string {
  const lines: string[] = [];
  if (d.symptoms.trim()) lines.push(d.symptoms.trim());
  if (d.lightCodes.length)
    lines.push(`Warning lights on: ${d.lightCodes.map(lightLabel).join(", ")}.`);
  if (d.flashing) lines.push("The engine light is flashing.");
  return lines.join("\n");
}

export function measurementsJson(d: DiagInput): string | undefined {
  const off = d.measureOff.trim();
  const run = d.measureRun.trim();
  const m: Record<string, string> = {};
  if (off) m.engine_off_v = `${off} V`;
  if (run) m.running_v = `${run} V`;
  return Object.keys(m).length ? JSON.stringify(m) : undefined;
}

/** Wraps an upload as a File whose name carries an extension the backend allow-list accepts. */
function withValidExt(file: Blob, name: string, exts: string[], fallback: string): File {
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  const keep = name && exts.includes(ext);
  return new File([file], keep ? name : fallback, { type: file.type });
}

export function buildRunForm(d: DiagInput, o: RunOptions): FormData {
  const fd = new FormData();
  fd.append("text", composedSymptoms(d, o.lightLabel));
  fd.append("vehicle_text", vehicleText(d));
  for (const c of d.dtcCodes) fd.append("dtc_codes", c.toUpperCase());
  const m = measurementsJson(d);
  if (m) fd.append("measurements", m);
  if (d.audioContext) fd.append("audio_context", d.audioContext);
  fd.append("language", o.language);
  if (o.llmModel) fd.append("llm_model", o.llmModel);
  if (o.vlmModel) fd.append("vlm_model", o.vlmModel);
  if (d.photo) fd.append("image", withValidExt(d.photo, d.photo.name, IMG_EXT, "dashboard.jpg"));
  if (d.audio && d.audioName)
    fd.append("audio", withValidExt(d.audio, d.audioName, AUDIO_EXT, "clip.wav"));
  return fd;
}

export function buildResumeForm(runId: string, a: ResumeAnswer): FormData {
  const fd = new FormData();
  fd.append("run_id", runId);
  if (a.vehicleText) fd.append("vehicle_text", a.vehicleText);
  if (a.symptoms) fd.append("symptoms", a.symptoms);
  for (const c of a.dtcCodes ?? []) fd.append("dtc_codes", c.toUpperCase());
  if (a.image) fd.append("image", withValidExt(a.image, a.image.name, IMG_EXT, "dashboard.jpg"));
  if (a.audio && a.audioName) fd.append("audio", withValidExt(a.audio, a.audioName, AUDIO_EXT, "clip.wav"));
  return fd;
}
