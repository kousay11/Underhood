// Result (screens 20-26): urgency hero (the critic's calibrated verdict — the client
// never re-derives urgency), "For you" tab, mechanic tab (vision boxes / audio /
// hypotheses / quality / work order), and the PDF share action.
import { useState } from "react";
import {
  AlertTriangle, Activity, Check, ChevronLeft, ChevronDown, Clock, Copy, FileText,
  Gauge, Info, Lightbulb, ListChecks, OctagonAlert, RefreshCw, Wrench,
} from "lucide-react";
import type { Lang } from "@/i18n";
import type { EvidenceItem, MechLight, ReportEvent, ReportMechanic } from "@/lib/report";
import { confTier, pdfUrl, reportStats } from "@/lib/report";
import { fixMojibake } from "@/lib/mojibake";
import { AudioCard } from "@/components/AudioCard";
import { DtcCard } from "@/components/DtcCard";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { LIGHT_ICONS } from "./Wizard";

type T = (k: string) => string;

const URGENCY: Record<string, { icon: typeof AlertTriangle; cls: string; glow: string; border: string }> = { stop: { icon: OctagonAlert, cls: "text-destructive", glow: "glow-red", border: "border-destructive/60" }, soon: { icon: AlertTriangle, cls: "text-warning", glow: "glow-amber", border: "border-warning/50" }, monitor: { icon: Activity, cls: "text-success", glow: "glow-cyan", border: "border-success/50" } };

export default function ResultView({
  t,
  report,
  tapped,
  elapsedMs,
  photoUrl,
  onNew,
  onExit,
}: {
  t: T;
  lang: Lang;
  report: ReportEvent;
  tapped: string[];
  startedAt: number;
  elapsedMs: number;
  photoUrl?: string;
  onNew: () => void;
  onExit: () => void;
}) {
  const [tab, setTab] = useState<"client" | "mech">("client");
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [showSources, setShowSources] = useState(false);
  const [openHyp, setOpenHyp] = useState<number | null>(0);

  const client = report.client ?? { lights_explained: [], urgency_sentence: "", likely_causes: [], what_to_do_now: [] };
  const mech: ReportMechanic = report.mechanic ?? ({} as ReportMechanic);
  const urgency = report.urgency ?? "monitor";
  const meta = URGENCY[urgency] ?? URGENCY.monitor;
  const stats = reportStats(report, tapped);
  const seconds = Math.max(1, Math.round(elapsedMs / 1000));

  const heroLabel = t(urgency === "stop" ? "res.stop" : urgency === "soon" ? "res.soon" : "res.monitor");
  const heroSub = (client.what_to_do_now ?? []).slice(0, 2).join(" · ");

  const vehicle = (() => {
    const v = report.vehicle;
    if (!v) return "";
    const s = (x: unknown) => (x === undefined || x === null || x === "" ? "" : String(x));
    return [s(v.make), s(v.model), s(v.year), s(v.mileage_km) ? `${s(v.mileage_km)} ${t("wiz.km")}` : ""].filter(Boolean).join(" ");
  })();

  return (
    <div className="relative mx-auto flex h-full max-w-md flex-col">
      <img src="/bg_content.png" alt="" className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover" />

      {/* header */}
      <div className="px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <button type="button" onClick={onExit} className="elev-1 flex size-9 items-center justify-center rounded-full border border-border/50 bg-secondary/40 text-foreground/85" aria-label="back">
            <ChevronLeft className="size-5" />
          </button>
          <div className="min-w-0 flex-1 text-center">
            <h2 className="truncate text-[15px] font-extrabold tracking-tight">{t("app.name")}</h2>
            <p className="truncate text-[11px] text-muted-foreground">{vehicle || t("res.untitled")}</p>
          </div>
          <a href={pdfUrl(report.report_id)} download className="elev-1 flex size-9 items-center justify-center rounded-full border border-border/50 bg-secondary/40 text-foreground/85" aria-label="PDF">
            <FileText className="size-4" />
          </a>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-1">
        {/* urgency hero */}
        <div className={cn("chip-in space-y-2.5 rounded-3xl border-2 p-5 bg-card/85", meta.glow, urgency === "stop" ? "border-dashed" : "border-solid", meta.border)}>
          <div className="flex items-center gap-3">
            <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-2xl bg-background/50", meta.cls)}>
              <meta.icon className={cn("size-7", urgency === "stop" && "stop-pulse")} />
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn("font-mono text-sm font-extrabold uppercase tracking-[0.18em]", meta.cls)}>{heroLabel}</p>
              <p className="text-[11px] text-muted-foreground">{vehicle}</p>
            </div>
            <span className="flex shrink-0 items-center gap-1 rounded-full border border-border/50 bg-secondary/40 px-2.5 py-1 font-mono text-[11px] font-bold text-muted-foreground">
              <Clock className="size-3.5" /> {seconds}s
            </span>
          </div>
          <p className="text-lg font-bold leading-snug text-foreground">{fixMojibake(client.urgency_sentence ?? "")}</p>
          {heroSub && <p className="text-[12.5px] leading-snug text-muted-foreground">{fixMojibake(heroSub)}</p>}
          <div className="flex gap-2 pt-1">
            <span className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border/40 bg-secondary/30 py-1.5 font-mono text-[11px] font-bold text-muted-foreground">
              <Lightbulb className="size-3.5" /> {stats.lights}
            </span>
            <span className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-border/40 bg-secondary/30 py-1.5 font-mono text-[11px] font-bold text-muted-foreground">
              <ListChecks className="size-3.5" /> {t("res.sources")} {stats.sources}
            </span>
          </div>
        </div>

        {/* tabs */}
        <div className="flex gap-1.5 rounded-full border border-border/40 bg-secondary/25 p-1">
          {(["client", "mech"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={cn(
                "flex-1 rounded-full py-2 text-[12.5px] font-bold uppercase tracking-wide transition-all",
                tab === k ? "bg-primary/15 text-primary glow-cyan" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {k === "client" ? t("res.forYou") : t("res.mechanic")}
            </button>
          ))}
        </div>

        {tab === "client" ? (
          <div className="space-y-4">
            {client.lights_explained?.length > 0 && (
              <section className="glow-amber rounded-2xl border border-warning/25 bg-card/70 p-4">
                <CardTitle icon={Lightbulb} text={t("res.lightsExplained")} />
                <ul className="space-y-2.5">
                  {client.lights_explained.map((line, i) => (
                    <li key={i} className="flex gap-2.5 text-[13px] leading-snug">
                      <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning" />
                      <span>{fixMojibake(line)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {client.likely_causes?.length > 0 && (
              <section className="rounded-2xl border border-border/50 bg-card/60 p-4">
                <CardTitle icon={Wrench} text={t("res.likelyCauses")} />
                <ol className="space-y-2.5">
                  {client.likely_causes.map((line, i) => (
                    <li key={i} className="flex gap-2.5 text-[13px] leading-snug">
                      <span className="flex size-5.5 shrink-0 items-center justify-center rounded-full bg-primary/15 font-mono text-[11px] font-bold text-primary">{i + 1}</span>
                      <span>{fixMojibake(line)}</span>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {client.what_to_do_now?.length > 0 && (
              <section className="glow-cyan rounded-2xl border border-primary/25 bg-card/70 p-4">
                <div className="flex items-center justify-between">
                  <CardTitle icon={Check} text={t("res.whatToDo")} />
                  <span className="font-mono text-[11px] font-bold text-primary">{checked.size}/{client.what_to_do_now.length}</span>
                </div>
                <ul className="mt-1 space-y-1">
                  {client.what_to_do_now.map((line, i) => {
                    const on = checked.has(i);
                    return (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() =>
                            setChecked((prev) => {
                              const next = new Set(prev);
                              if (next.has(i)) next.delete(i);
                              else next.add(i);
                              return next;
                            })
                          }
                          className="flex w-full items-start gap-2.5 rounded-lg p-1 text-left"
                        >
                          <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-all", on ? "border-primary bg-primary/20 text-primary" : "border-border/70 text-transparent")}>
                            <Check className="size-3.5" />
                          </span>
                          <span className={cn("text-[13px] leading-snug", on && "text-muted-foreground line-through")}>{fixMojibake(line)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {mech.evidence?.length > 0 && (
              <section className="rounded-2xl border border-border/50 bg-card/60">
                <button type="button" onClick={() => setShowSources((s) => !s)} className="flex w-full items-center justify-between p-4">
                  <CardTitle icon={Info} text={`${t("res.sources")} (${mech.evidence.length})`} />
                  <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", showSources && "rotate-180")} />
                </button>
                {showSources && (
                  <div className="space-y-3 px-4 pb-4">
                    {mech.evidence.map((ev) => (
                      <EvidenceCard key={ev.id} ev={ev} />
                    ))}
                  </div>
                )}
              </section>
            )}

            {mech.dtc?.length > 0 && (
              <section className="space-y-3">
                {mech.dtc.map((dtc) => (
                  <DtcCard key={dtc.code} rec={dtc} />
                ))}
              </section>
            )}

            {report.uncertainty && (
              <p className="flex gap-2 rounded-xl border border-border/40 bg-secondary/25 p-3 text-[12px] leading-snug text-muted-foreground">
                <Info className="mt-0.5 size-4 shrink-0" />
                {fixMojibake(report.uncertainty)}
              </p>
            )}

            <a href={pdfUrl(report.report_id)} download className="grad-cta elev-2 flex h-13 w-full items-center justify-center gap-2 rounded-2xl text-base font-extrabold text-primary-foreground">
              <FileText className="size-5" /> {t("res.pdf")}
            </a>
          </div>
        ) : (
          <div className="space-y-4">
            {/* vision */}
            <section className="rounded-2xl border border-border/50 bg-card/60 p-4">
              <div className="flex items-center justify-between">
                <CardTitle icon={Gauge} text={`${t("res.vision")} · YOLO11`} />
                <Badge variant="outline" className="font-mono text-[11px]">{mech.perception?.lights?.length ?? 0}</Badge>
              </div>
              {photoUrl ? (
                <VisionPhoto src={photoUrl} lights={mech.perception?.lights ?? []} />
              ) : (
                <p className="mt-3 rounded-xl border border-dashed border-border/50 p-3 text-[12px] text-muted-foreground">{t("res.noPhoto")}</p>
              )}
              {(mech.perception?.lights ?? []).length > 0 && (
                <ul className="mt-3 space-y-2">
                  {(mech.perception?.lights ?? []).map((l, i) => (
                    <li key={i} className="flex items-center gap-2.5">
                      <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border", l.colour === "red" ? "border-destructive/60 text-destructive" : "border-warning/60 text-warning")}>
                        {(() => { const Icon = LIGHT_ICONS[l.name] ?? Lightbulb; return <Icon className="size-3.5" />; })()}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{l.name}</span>
                      <span className="font-mono text-[11px] text-muted-foreground">{Math.round((l.confidence ?? 0) * 100)}%</span>
                      <span className={cn("w-14 text-right font-mono text-[10px] font-bold uppercase", l.colour === "red" ? "text-destructive" : "text-warning")}>{l.colour}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* audio */}
            {mech.perception?.audio && <AudioCard a={mech.perception.audio} />}

            {/* hypotheses */}
            <section className="rounded-2xl border border-border/50 bg-card/60 p-4">
              <CardTitle icon={Wrench} text={`${t("res.hypotheses")} (${(mech.hypotheses ?? []).length})`} />
              <div className="mt-2 space-y-2.5">
                {(mech.hypotheses ?? []).map((h, i) => {
                  const open = openHyp === i;
                  return (
                    <div key={i} className="chip-in overflow-hidden rounded-xl border border-border/50 bg-background/40">
                      <button type="button" onClick={() => setOpenHyp(open ? null : i)} className="flex w-full items-center gap-2.5 p-3 text-left">
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/15 font-mono text-[11px] font-bold text-primary">{i + 1}</span>
                        <span className="min-w-0 flex-1 text-[13px] font-bold leading-snug">{fixMojibake(h.cause)}</span>
                        <Badge
                          variant={h.confidence >= 0.75 ? "default" : h.confidence >= 0.5 ? "secondary" : "outline"}
                          className={cn("shrink-0 font-mono text-[10px]", confTier(h.confidence) === "low" && "text-muted-foreground")}
                        >
                          {Math.round((h.confidence ?? 0) * 100)}%
                        </Badge>
                      </button>
                      {open && (
                        <div className="space-y-2.5 border-t border-border/40 p-3">
                          <div className="flex flex-wrap gap-1.5">
                            {h.system && <Badge variant="outline" className="text-[10px]">{h.system}</Badge>}
                            {h.dtc_families?.map((f) => (
                              <Badge key={f} variant="secondary" className="font-mono text-[10px]">{f}</Badge>
                            ))}
                            {h.labour && <Badge variant="secondary" className="font-mono text-[10px]">{h.labour}</Badge>}
                          </div>
                          {h.rationale && <p className="text-[12.5px] leading-snug text-foreground/85">{fixMojibake(h.rationale)}</p>}
                          {h.supported_by_sources && h.support_score !== null && (
                            <div>
                              <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground">
                                <span>D1 · sources ✓</span>
                                <span>{h.support_score.toFixed(2)}</span>
                              </div>
                              <div className="mt-1 h-1.5 rounded-full bg-border/40">
                                <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.min(100, h.support_score * 100)}%` }} />
                              </div>
                            </div>
                          )}
                          {h.sources?.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {h.sources.map((s) => (
                                <span key={s} className="rounded-md border border-border/50 bg-secondary/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                  {s}
                                </span>
                              ))}
                            </div>
                          )}
                          {h.likely_parts?.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {h.likely_parts.map((p) => (
                                <span key={p} className="rounded-full border border-border/50 px-2 py-0.5 text-[11px] text-foreground/75">{fixMojibake(p)}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* quality */}
            {(report.uncertainty || (report.safety_flags ?? []).length > 0) && (
              <section className="rounded-2xl border border-border/50 bg-card/60 p-4">
                <CardTitle icon={Info} text={t("res.quality")} />
                <div className="space-y-2">
                  {report.uncertainty && <p className="text-[12.5px] leading-snug text-muted-foreground">{fixMojibake(report.uncertainty)}</p>}
                  {report.safety_flags?.map((f, i) => (
                    <p key={i} className="flex gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-[12px] text-destructive-foreground">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                      {fixMojibake(f)}
                    </p>
                  ))}
                </div>
              </section>
            )}

            {/* work order (screen 26) */}
            <WorkOrder
              t={t}
              id={report.report_id ?? ""}
              vehicle={vehicle}
              urgency={urgency}
              hypotheses={mech.hypotheses ?? []}
              checksFirst={mech.checks_first ?? []}
              onNew={onNew}
              pdf={pdfUrl(report.report_id)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function CardTitle({ icon: Icon, text }: { icon: typeof Wrench; text: string }) {
  return (
    <div className="flex items-center gap-2">
      <Icon className="size-4 text-primary" />
      <h3 className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{text}</h3>
    </div>
  );
}

function VisionPhoto({ src, lights }: { src: string; lights: MechLight[] }) {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  return (
    <div className="relative mt-3 overflow-hidden rounded-xl">
      <img src={src} alt="" className="w-full" onLoad={(e) => { const img = e.target as HTMLImageElement; setNat({ w: img.naturalWidth, h: img.naturalHeight }); }} />
      {nat &&
        lights
          .filter((l) => Array.isArray(l.bbox) && l.bbox.length === 4)
          .map((l, i) => {
            const [x1, y1, x2, y2] = (l.bbox as number[]) ?? [];
            const left = (x1 / nat.w) * 100;
            const top = (y1 / nat.h) * 100;
            const width = ((x2 - x1) / nat.w) * 100;
            const height = ((y2 - y1) / nat.h) * 100;
            const red = l.colour === "red";
            return (
              <div
                key={i}
                className={cn("absolute rounded-md border-2", red ? "border-destructive bg-destructive/10" : "border-warning bg-warning/10")}
                style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}
              >
                <span className={cn("absolute -top-5 left-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-bold text-background", red ? "bg-destructive" : "bg-warning")}>
                  {Math.round((l.confidence ?? 0) * 100)}%
                </span>
              </div>
            );
          })}
    </div>
  );
}

function EvidenceCard({ ev }: { ev: EvidenceItem }) {
  const page = typeof ev.citation?.page === "number" ? ev.citation.page : null;
  return (
    <div className="rounded-xl border border-border/50 bg-background/40 p-3">
      <div className="flex items-center gap-2">
        <span className="rounded-md bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-primary">{ev.id}</span>
        {ev.doc_type?.[0] && <Badge variant="outline" className="text-[10px]">{ev.doc_type[0]}</Badge>}
        {typeof ev.score === "number" && <span className="ml-auto font-mono text-[10px] text-muted-foreground">{ev.score.toFixed(2)}</span>}
      </div>
      {ev.header && <p className="mt-2 font-mono text-[10.5px] uppercase tracking-wide text-muted-foreground">{ev.header}</p>}
      {ev.text && <p className="mt-1.5 text-[12.5px] leading-snug text-foreground/80">“{fixMojibake(ev.text)}”</p>}
      <p className="mt-1.5 font-mono text-[10px] text-muted-foreground">
        {fixMojibake(ev.source)}
        {page !== null ? ` · p. ${page}` : ""}
      </p>
    </div>
  );
}

function WorkOrder({
  t,
  id,
  vehicle,
  urgency,
  hypotheses,
  checksFirst,
  onNew,
  pdf,
}: {
  t: T;
  id: string;
  vehicle: string;
  urgency: string;
  hypotheses: { cause: string; rank?: number }[];
  checksFirst: string[];
  onNew: () => void;
  pdf: string;
}) {
  const [copied, setCopied] = useState(false);
  const stop = urgency === "stop";
  return (
    <section className="overflow-hidden rounded-2xl border border-border/60 bg-[#f2efe6] text-slate-800 elev-2">
      <div className="relative p-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="font-mono text-[11px] font-extrabold uppercase tracking-[0.18em]">Work Order</p>
            <p className="mt-0.5 font-mono text-[11px] text-slate-500">#{id}</p>
          </div>
          {stop && (
            <span className="-rotate-6 rounded border-2 border-slate-700 px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-[0.2em] text-slate-700">
              STOP
            </span>
          )}
        </div>
        {vehicle && <p className="mt-3 text-sm font-bold">{vehicle}</p>}
        <ol className="mt-2 space-y-1">
          {hypotheses.map((h, i) => (
            <li key={i} className="flex gap-2 text-[12.5px] leading-snug">
              <span className="font-mono font-bold">{i + 1}.</span>
              {fixMojibake(h.cause)}
            </li>
          ))}
        </ol>
        {checksFirst.length > 0 && (
          <div className="mt-3">
            <p className="font-mono text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-500">{t("res.checks")}</p>
            <ul className="mt-1 space-y-1">
              {checksFirst.map((c, i) => (
                <li key={i} className="flex items-start gap-2 text-[12px]">
                  <span className="mt-1 size-3 shrink-0 rounded-sm border border-slate-400" />
                  {fixMojibake(c)}
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-4 flex items-center justify-between border-t border-slate-300 pt-3">
          <p className="font-mono text-[10px] uppercase tracking-wide text-slate-500">
            UnderHood · {new Date().toLocaleDateString()}
          </p>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(pdf).then(
                () => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                },
                () => {},
              );
            }}
            className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600"
          >
            <Copy className="size-3.5" /> {copied ? "✓" : t("res.pdf")}
          </button>
        </div>
      </div>
      <a href={pdf} download className="flex h-11 w-full items-center justify-center gap-2 border-t border-slate-300 bg-[#0e131b] text-[13px] font-extrabold text-[#8be9ff]">
        <FileText className="size-4" /> {t("res.pdf")}
      </a>
      <div className="space-y-2 bg-[#e8e3d4] p-3">
        <p className="text-[10.5px] leading-snug text-slate-600">
          ⚠ {t("res.uncertaintyNote")}
        </p>
        <button type="button" onClick={onNew} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border-2 border-slate-700 text-[12.5px] font-extrabold text-slate-700">
          <RefreshCw className="size-4" /> {t("res.new")}
        </button>
      </div>
    </section>
  );
}
