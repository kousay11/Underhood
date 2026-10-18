// Shapes returned by the backend (garage_agent.graph.summarise / api.py).

export type Urgency = 'stop' | 'soon' | 'monitor';
export type Confidence = 'high' | 'medium' | 'low';
export type JobStatus = 'queued' | 'running' | 'needs_info' | 'done' | 'error';
export type AudioContext = 'idle' | 'startup' | 'braking' | 'driving' | 'unknown';
export type UiLanguage = 'fr' | 'en';
/** driver: plain-language form (no fault codes); pro: mechanic / auto electrician (OBD codes, measurements) */
export type Role = 'driver' | 'pro';

export interface VehicleInput {
  make?: string;
  model?: string;
  year?: number;
  mileage?: number;
  fuel?: string;
}

export interface DiagnoseRequest {
  text: string;
  vehicle: VehicleInput;
  dtc_codes: string[];
  audio_context: AudioContext;
  lights_flashing: boolean;
  lights_selected: string[];
  ui_language: UiLanguage;
  allow_incomplete: boolean;
}

export interface Question {
  field: 'make' | 'model' | 'year' | 'mileage' | 'input';
  text: string;
  required: boolean;
}

export interface ClientMessage {
  headline: string;
  urgency: Urgency;
  urgency_label: string;
  urgency_text?: string;
  safety_message: string;
  lights: { light: string; meaning: string }[];
  likely_causes: string[];
  what_to_do: string[];
  uncertainty: string;
  disclaimer: string;
  confidence: Confidence;
  language: string;
}

export interface Hypothesis {
  rank: number;
  cause: string;
  system?: string;
  confidence: Confidence;
  support?: number | null;
  evidence: string[];
  reasoning?: string;
  checks?: string[];
  parts?: string[];
  notes?: string[];
}

export interface Source {
  ref: string;
  title: string;
  make?: string;
  model?: string;
  page?: number;
  url?: string;
  filter_level?: string;
  cited?: boolean;
}

export interface WorkOrder {
  id: string;
  vehicle: VehicleInput;
  urgency: { level: Urgency; label: string; reasons: string[] };
  perception: {
    lights: { ref: string; light_id: string; name: string; colour: string; colour_source: string; confidence: number }[];
    audio: { status?: string; label?: string; p?: number; meaning?: string; context?: string; flags?: string[]; reason?: string };
  };
  hypotheses: Hypothesis[];
  dtc: { code: string; found?: boolean; title?: string; family?: Record<string, string>; repair?: { estimated_hours?: number[]; estimated_cost_eur?: number[] } }[];
  checks_first: string[];
  parts_and_labour: { parts: string[]; labour_hours?: number[] | null; cost_eur?: number[] | null; basis?: string | null };
  sources: Source[];
  attachments: { photo?: string | null; audio?: string | null };
  critic: { status: string; flags: string[]; edits: string[]; decision_backend?: string };
  uncertainty: string;
  disclaimer: string;
}

export interface DetectedLight {
  light_id: string;
  short?: string;
  name_fr?: string;
  name_en?: string;
  confidence?: number;
  box?: number[] | null;
  colour?: string;
}

/** Vision agent output. status: ok | no_lights | not_provided | error */
export interface VisionInfo {
  status: string;
  image_size?: number[] | null;
  lights?: DetectedLight[];
  has_annotated?: boolean;
}

/** Audio agent output. status: confident | uncertain | unavailable | error | not_provided */
export interface AudioInfo {
  status?: string;
  label?: string;
  p?: number;
  top?: { label: string; p: number }[];
  context?: string;
  flags?: string[];
  envelope?: number[];
  has_spectrogram?: boolean;
  duration?: number;
  normal?: boolean;
  meaning_fr?: string;
  meaning_en?: string;
  reason?: string;
}

/** What the finished agents already know while the graph is still running (api._partial). */
export interface JobPartial {
  vision?: VisionInfo;
  audio?: AudioInfo;
  retrieval?: { filter_used?: string; n_sources: number; sources: string[]; dtc: string[]; lights: { light_id: string; urgency: Urgency }[] };
  diagnosis?: { n_hypotheses: number; urgency?: Urgency };
  critic?: { status?: string; urgency?: Urgency; overall_confidence?: Confidence };
  vehicle?: { make?: string; model?: string; year?: number };
}

export interface DiagnosisResult {
  id: string;
  status: 'needs_info' | 'done';
  vehicle?: Record<string, unknown>;
  language?: string;
  questions: Question[];
  missing?: string[];
  notes?: { type: string; text?: string }[];
  errors: string[];
  client?: ClientMessage;
  work_order?: WorkOrder;
  has_pdf?: boolean;
  vision?: VisionInfo;
  audio?: AudioInfo;
  retrieval?: { filter_used?: string; evidence?: { S?: { ref: string; header?: string; citation?: string; excerpt?: string }[] } };
  critic?: { status: string; overall_confidence: Confidence; urgency: Urgency; flags: string[] };
  timings?: Record<string, number>;
  llm_used?: Record<string, boolean>;
}

export interface Job {
  id: string;
  status: JobStatus;
  steps?: string[];
  stage?: string | null;
  error?: string;
  partial?: JobPartial;
  result?: DiagnosisResult;
}

export interface HistoryItem {
  id: string;
  date: string;
  vehicle: string;
  make?: string;
  urgency?: Urgency;
  headline?: string;
}

export interface Health {
  ok: boolean;
  version: string;
  llm: { configured: boolean; ok: boolean; model?: string };
  rag: { ok: boolean; collection?: string; error?: string };
  decision: { backend: string; ok: boolean; model?: string };
  vision: { backend: string; yolo_weights: boolean; vlm: boolean };
  audio: { available: boolean };
}
