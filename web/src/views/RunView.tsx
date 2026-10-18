// The diagnosis run: consumes the backend SSE stream (POST /diag/run, then
// POST /diag/resume on interrupt) and renders the pipeline steps as they happen.
// The client never re-runs perception on a resume — it only answers the interrupt.
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, X } from "lucide-react";
import type { Lang } from "@/i18n";
import { buildResumeForm, buildRunForm, type ResumeAnswer } from "@/lib/diag";
import { sseStream } from "@/lib/api";
import type { ReportEvent } from "@/lib/report";
import { lightLabel } from "@/data/lights";
import { fixMojibake } from "@/lib/mojibake";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { WizardInput } from "./Wizard";

type T = (k: string) => string;

interface Interrupt {
  runId: string;
  question: string;
  missing: string[];
}

function stepIndex(node: string): number {
  if (node === "intake") return 0;
  if (node === "vision" || node === "audio") return 1;
  if (node === "diagnostic") return 2;
  if (node === "critic") return 3;
  return 4;
}

/** Advance the step flags: everything before the node is done, the node itself
 * stays "active" until the next node (or the report event) closes it. */
function advanceDone(prev: boolean[], idx: number): boolean[] {
  return prev.map((_, i) => (i < idx ? true : i === idx ? false : prev[i]));
}

export default function RunView({
  t,
  lang,
  input,
  llmOverride,
  vlmOverride,
  onReport,
  onExit,
}: {
  t: T;
  lang: Lang;
  input: WizardInput;
  llmOverride?: string;
  vlmOverride?: string;
  onReport: (r: ReportEvent) => void;
  onExit: () => void;
}) {
  const [done, setDone] = useState<boolean[]>([false, false, false, false, false]);
  const [active, setActive] = useState(0);
  const [detail, setDetail] = useState<string[]>(["", "", "", "", ""]);
  const [interrupt, setInterrupt] = useState<Interrupt | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [answer, setAnswer] = useState<ResumeAnswer>({});
  const [resuming, setResuming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const finished = useRef(false);

  useEffect(() => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    async function consume(url: string, form: FormData) {
      try {
        for await (const ev of sseStream(url, form, ctrl.signal)) {
          if (finished.current) return;
          let d: Record<string, unknown>;
          try {
            d = JSON.parse(ev.data) as Record<string, unknown>;
          } catch {
            continue;
          }
          if (ev.event === "node") {
            const node = String(d.node ?? "");
            const st = (d.state ?? {}) as Record<string, unknown>;
            const idx = stepIndex(node);
            setInterrupt(null);
            setActive(idx);
            setDone((prev) => advanceDone(prev, idx));
            setDetail((prev) => {
              const next = [...prev];
              if (node === "intake") {
                const v = (st.vehicle ?? {}) as Record<string, unknown>;
                next[0] = [v.make, v.model, v.year].filter(Boolean).join(" ");
              } else if (node === "vision") {
                const lights = st.lights;
                next[1] = Array.isArray(lights) && lights.length ? `${lights.length} ✓` : next[1];
              } else if (node === "audio") {
                const a = st.audio as { label?: string; confidence?: number } | null | undefined;
                if (a && a.label) next[1] = next[1] ? `${next[1]} · ${a.label}` : a.label;
              } else if (node === "diagnostic") {
                const ev2 = st.evidence;
                const hyp = st.hypotheses;
                next[2] = [
                  Array.isArray(ev2) ? `${ev2.length} ${t("run.evidence")}` : null,
                  Array.isArray(hyp) ? `${hyp.length} ${t("run.hyp")}` : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
              } else if (node === "critic") {
                next[3] = String(st.urgency ?? "");
              } else if (node === "writer") {
                next[4] = "PDF";
              }
              return next;
            });
          } else if (ev.event === "interrupt") {
            setInterrupt({
              runId: String(d.run_id ?? ""),
              question: String(d.question ?? ""),
              missing: Array.isArray(d.missing) ? (d.missing as string[]) : [],
            });
          } else if (ev.event === "report") {
            finished.current = true;
            setDone([true, true, true, true, true]);
            // SAFETY: the writer node's SSE `report` event payload IS the ReportEvent
            // contract (backend/car_diag/agents/writer.py -> server.py _sse), validated at
            // render time by the ReportEvent type; a malformed stream fails loud below.
            onReport(d as unknown as ReportEvent);
            return;
          } else if (ev.event === "error") {
            finished.current = true;
            setErr(String(d.error ?? t("run.error")));
          }
        }
      } catch (e) {
        if (!finished.current && (e as Error).name !== "AbortError") {
          setErr(e instanceof Error ? e.message : String(e));
        }
      }
    }

    consume(
      "/diag/run",
      buildRunForm(input, { lightLabel, language: lang, llmModel: llmOverride, vlmModel: vlmOverride }),
    );
    return () => {
      finished.current = true;
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function resume() {
    if (!interrupt || !interrupt.runId) return;
    setResuming(true);
    setErr(null);
    const form = buildResumeForm(interrupt.runId, answer);
    setInterrupt(null);
    // keep the same stream-consumption contract: a fresh /diag/resume SSE
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      for await (const ev of sseStream("/diag/resume", form, ctrl.signal)) {
        if (finished.current) return;
        let d: Record<string, unknown>;
        try {
          d = JSON.parse(ev.data) as Record<string, unknown>;
        } catch {
          continue;
        }
        if (ev.event === "node") {
          const node = String(d.node ?? "");
          const idx = stepIndex(node);
          setActive(idx);
          setDone((prev) => prev.map((_, i) => (i < idx ? true : prev[i])));
        } else if (ev.event === "interrupt") {
          setInterrupt({
            runId: String(d.run_id ?? ""),
            question: String(d.question ?? ""),
            missing: Array.isArray(d.missing) ? (d.missing as string[]) : [],
          });
        } else if (ev.event === "report") {
          finished.current = true;
          setDone([true, true, true, true, true]);
          // SAFETY: same report contract as the /diag/run stream above.
          onReport(d as unknown as ReportEvent);
          return;
        } else if (ev.event === "error") {
          finished.current = true;
          setErr(String(d.error ?? t("run.error")));
        }
      }
    } catch (e) {
      if (!finished.current && (e as Error).name !== "AbortError") {
        setErr(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setResuming(false);
    }
  }

  const steps = [
    { label: t("run.intake"), icon: "01" },
    { label: t("run.vision"), icon: "02" },
    { label: t("run.diagnostic"), icon: "03" },
    { label: t("run.critic"), icon: "04" },
    { label: t("run.writer"), icon: "05" },
  ];

  const m = interrupt?.missing.join(" ").toLowerCase() ?? "";
  const wantsVehicle = m.includes("vehicle") || m.includes("make");
  const wantsSymptoms = m.includes("symptom") || m.includes("at least one") || m.includes("description");
  const wantsDtc = m.includes("dtc") || m.includes("code");
  const wantsPhoto = m.includes("photo") || m.includes("image");
  const wantsAudio = m.includes("sound") || m.includes("audio");

  return (
    <div className="relative mx-auto flex h-full max-w-md flex-col">
      <img src="/bg_content.png" alt="" className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover" />

      <div className="px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onExit}
            className="elev-1 flex size-10 items-center justify-center rounded-full border border-border/50 bg-secondary/40 text-foreground/85"
            aria-label={t("run.cancel")}
          >
            <X className="size-5" />
          </button>
          <div className="flex-1">
            <h2 className="text-lg font-extrabold tracking-tight">{t("run.title")}</h2>
            <p className="text-[11px] text-muted-foreground">
              {input.make}
              {input.model ? ` · ${input.model}` : ""}
            </p>
          </div>
          <div className="w-10" />
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 pb-4">
        {/* pipeline steps */}
        <div className="space-y-1.5 rounded-2xl border border-border/50 bg-card/60 p-3">
          {steps.map((s, i) => (
            <div key={s.icon} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
              {done[i] ? (
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/20 text-primary glow-cyan">
                  <Check className="size-4" />
                </span>
              ) : active === i && !interrupt ? (
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
                  <Loader2 className="size-4 animate-spin text-primary" />
                </span>
              ) : (
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border/60 text-muted-foreground">
                  <span className="font-mono text-[10px] font-bold">{s.icon}</span>
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm font-semibold", active === i && !done[i] ? "text-foreground" : "text-muted-foreground")}>{s.label}</p>
              </div>
              {detail[i] && <p className="max-w-[45%] truncate text-right text-[11px] text-muted-foreground">{detail[i]}</p>}
            </div>
          ))}
        </div>

        {/* inline interrupt (US10) — answered via POST /diag/resume, no re-perception */}
        {interrupt && (
          <div className="glow-amber chip-in space-y-3 rounded-2xl border border-warning/40 bg-warning/5 p-4">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" />
              <div className="space-y-1">
                <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-warning">{t("run.need")}</p>
                <p className="text-sm leading-snug text-foreground">{fixMojibake(interrupt.question)}</p>
                <p className="text-[11px] text-muted-foreground">{t("run.hint")}</p>
              </div>
            </div>
            {(wantsVehicle || wantsSymptoms) && (
              <textarea
                className="h-20 w-full resize-none rounded-xl border border-border/60 bg-background/60 p-2.5 text-sm outline-none focus:border-primary/60"
                placeholder={t("run.phVehicleSymptoms")}
                value={answer.vehicleText ?? ""}
                onChange={(e) =>
                  setAnswer((a) => ({ ...a, vehicleText: e.target.value }))
                }
              />
            )}
            {wantsDtc && (
              <input
                className="h-10 w-full rounded-xl border border-border/60 bg-background/60 p-2.5 font-mono text-sm uppercase outline-none focus:border-primary/60"
                placeholder="P0562, C1234"
                value={answer.dtcCodes?.join(", ") ?? ""}
                onChange={(e) =>
                  setAnswer((a) => ({
                    ...a,
                    dtcCodes: e.target.value.split(",").map((x) => x.trim().toUpperCase()).filter((x) => /^[PCBU][0-3][0-9A-F]{3}$/.test(x)),
                  }))
                }
              />
            )}
            {wantsPhoto && (
              <input
                type="file"
                accept="image/*"
                className="block w-full text-xs text-muted-foreground file:mr-2 file:rounded-full file:border-0 file:bg-primary/15 file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-primary"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setAnswer((a) => ({ ...a, image: f }));
                }}
              />
            )}
            {wantsAudio && (
              <input
                type="file"
                accept="audio/*"
                className="block w-full text-xs text-muted-foreground file:mr-2 file:rounded-full file:border-0 file:bg-primary/15 file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-primary"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) setAnswer((a) => ({ ...a, audio: f }));
                }}
              />
            )}
            <Button
              className="grad-cta h-11 w-full gap-2 text-sm font-bold text-primary-foreground"
              variant="secondary"
              disabled={resuming}
              onClick={() => void resume()}
            >
              {resuming ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
              {t("run.resume")}
            </Button>
          </div>
        )}

        {err && (
          <div className="glow-red rounded-2xl border border-destructive/50 bg-destructive/5 p-4">
            <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-destructive">{t("run.error")}</p>
            <p className="mt-1 text-sm leading-snug text-foreground/90">{fixMojibake(err)}</p>
            <Button variant="outline" className="mt-3 h-9 w-full text-sm" onClick={onExit}>
              {t("run.cancel")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
