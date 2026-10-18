// Report event (the final `report` SSE frame of POST /diag/run) -> view model.
// The urgency is the critic's calibrated decision (US36): nothing here re-derives it.

export type Urgency = "stop" | "soon" | "monitor";

/** Full OBDex record as served by the retrieval service's /dtc (the writer embeds it in
 *  report.mechanic.dtc — US8/US37; the family-decode fields cover unknown codes). */
export interface DtcRecord {
  code: string;
  found?: boolean;
  category?: string;
  title?: string;
  description?: string;
  common_causes?: { cause: string; likelihood?: string | null }[];
  symptoms?: string[];
  flags?: Record<string, unknown>;
  repair?: {
    difficulty?: string;
    estimated_hours?: [number, number];
    estimated_cost_eur?: [number, number];
    diy_possible?: boolean;
  } & Record<string, unknown>;
  related_codes?: string[];
  source?: string;
  valid?: boolean;
  family?: string;
  subsystem?: string;
}

export interface ReportEvent {
  report_id: string;
  urgency?: Urgency;
  safety_flags?: string[];
  uncertainty?: string;
  generated_at?: string;
  vehicle?: Record<string, unknown>;
  client?: {
    lights_explained: string[];
    urgency_sentence: string;
    likely_causes: string[];
    what_to_do_now: string[];
    urgency?: string;
  };
  mechanic?: {
    hypotheses: {
      rank: number;
      cause: string;
      system: string;
      confidence: number;
      supported_by_sources: boolean | null;
      support_score: number | null;
      rationale: string;
      sources: string[];
      dtc_families: string[];
      likely_parts: string[];
      labour: string | null;
    }[];
    dtc: DtcRecord[];
    evidence: {
      id: string;
      text: string;
      source: string;
      score: number;
      header: string;
      doc_type: string[];
      citation: Record<string, unknown>;
    }[];
    checks_first: string[];
    perception: {
      lights: { code: string; name: string; colour: string; confidence: number; bbox: number[] | null; system: string }[];
      audio: { label: string; confidence: number; top3: [string, number][]; is_abnormal: boolean; system: string } | null;
      audio_context: string | null;
    };
    attachments: { photo: string | null; audio: string | null };
    safety_flags: string[];
    missing_inputs: string[];
    processing_errors: string[];
  };
  disclaimer?: string;
}

export type ReportMechanic = NonNullable<ReportEvent["mechanic"]>;
export type EvidenceItem = ReportMechanic["evidence"][number];
export type MechLight = ReportMechanic["perception"]["lights"][number];
export type PerceptionAudio = NonNullable<ReportMechanic["perception"]["audio"]>;
export type HypothesisItem = ReportMechanic["hypotheses"][number];

/** HIGH / MEDIUM / LOW from a 0..1 support or confidence score (the design's badges). */
export function confTier(score: number): "high" | "medium" | "low" {
  if (score >= 0.75) return "high";
  if (score >= 0.5) return "medium";
  return "low";
}

export function urgencyMeta(u: Urgency): { tone: Urgency } {
  return { tone: u };
}

export function pdfUrl(reportId: string): string {
  return `/diag/reports/${reportId}.pdf`;
}

/** Hero stats: lights = detected + tapped-but-undetected (dedup by code), sources = evidence cards. */
export function reportStats(report: ReportEvent, tappedCodes: string[]): { lights: number; sources: number } {
  const detected = report.mechanic?.perception?.lights ?? [];
  const detectedCodes = new Set(detected.map((l) => l.code));
  const extra = tappedCodes.filter((c) => !detectedCodes.has(c)).length;
  return { lights: detected.length + extra, sources: report.mechanic?.evidence?.length ?? 0 };
}
