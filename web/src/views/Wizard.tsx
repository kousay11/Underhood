// Screens 05-10 — the 5-step wizard: vehicle -> symptoms/DTCs/measurements ->
// lights/photo -> sound -> review (slide to launch). Builds only the wizard input;
// the multipart form is built at the seam (lib/diag.ts) when the run starts.
import { useCallback, useRef, useState } from "react";
import {
  AlertTriangle, AudioLines, BatteryCharging, Car, Check, ChevronLeft, CircleDashed, Cog, Compass,
  Disc, Disc3, Droplets, Image as ImageIcon, Lightbulb, Mic, Plus, Search, ShieldAlert, Square,
  Thermometer, X, Zap,
} from "lucide-react";
import { BRANDS, type Brand } from "@/data/brands";
import { TAP_LIGHTS } from "@/data/lights";
import { encodeWav } from "@/lib/wav";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type T = (k: string) => string;

export interface WizardInput {
  make: string;
  model: string;
  year: string;
  mileage: string;
  symptoms: string;
  flashing: boolean;
  dtcCodes: string[];
  measureOff: string;
  measureRun: string;
  lightCodes: string[];
  audioContext: "" | "idle" | "start-up" | "braking";
  photo?: File | null;
  photoUrl?: string;
  audio?: Blob | null;
  audioName?: string;
}

const EMPTY: WizardInput = {
  make: "", model: "", year: "", mileage: "", symptoms: "", flashing: false, dtcCodes: [],
  measureOff: "", measureRun: "", lightCodes: [], audioContext: "idle", photo: null, audio: null,
};

export const LIGHT_ICONS: Record<string, typeof Droplets> = {
  Oil: Droplets, Overheat: Thermometer, Charge: BatteryCharging, Brake: Disc3, Master: AlertTriangle,
  Airbag: ShieldAlert, CheckEng: Cog, ABS: Disc, ESP: Compass, Tire: CircleDashed,
};

const DTC_RE = /^[PCBU][0-3][0-9A-F]{3}$/;
const AUDIO_EXT = [".wav", ".mp3", ".m4a", ".ogg", ".flac", ".aac", ".opus"];
const CURRENT_YEAR = new Date().getFullYear();

/** Decode any browser-decodable audio (WebM/Opus from MediaRecorder included) to WAV. */
async function toWav(file: File): Promise<File> {
  const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
  if (AUDIO_EXT.includes(ext)) return file;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    const buf = await file.arrayBuffer();
    const decoded = await new Promise<AudioBuffer>((resolve, reject) =>
      ctx.decodeAudioData(buf, resolve, reject as unknown as () => void),
    );
    return new File([encodeWav(decoded)], "clip.wav", { type: "audio/wav" });
  } finally {
    void ctx.close();
  }
}

function voltHint(off: string, run: string): { label: string; cls: string; pos: number } | null {
  const v = off !== "" ? Number(off) : run !== "" ? Number(run) : NaN;
  if (Number.isNaN(v)) return null;
  const offMode = off !== "";
  // display-only hints for the entered multimeter values (the urgency verdict stays with the critic)
  if (offMode) {
    if (v < 11.8) return { label: "wiz.measureWeak", cls: "text-destructive", pos: (v - 9) / 7 };
    if (v < 12.4) return { label: "wiz.measureWeak", cls: "text-warning", pos: (v - 9) / 7 };
    if (v <= 12.9) return { label: "wiz.measureOk", cls: "text-success", pos: (v - 9) / 7 };
    return { label: "wiz.measureHigh", cls: "text-warning", pos: Math.min(1, (v - 9) / 7) };
  }
  if (v < 12.8) return { label: "wiz.measureNoCharge", cls: "text-destructive", pos: (v - 9) / 7 };
  if (v <= 14.4) return { label: "wiz.measureOkRun", cls: "text-success", pos: (v - 9) / 7 };
  return { label: "wiz.measureHigh", cls: "text-warning", pos: Math.min(1, (v - 9) / 7) };
}

export default function Wizard({
  t,
  onCancel,
  onLaunch,
}: {
  t: T;
  onCancel: () => void;
  onLaunch: (input: WizardInput) => void;
}) {
  const [step, setStep] = useState(1);
  const [w, setW] = useState<WizardInput>(EMPTY);
  const [brandQuery, setBrandQuery] = useState("");
  const [dtcDraft, setDtcDraft] = useState("");
  const [recording, setRecording] = useState(false);
  const [recSecs, setRecSecs] = useState(0);
  const [audioErr, setAudioErr] = useState<string | null>(null);
  const [slide, setSlide] = useState(0); // 0..1
  const [dragging, setDragging] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const yearsRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const camRef = useRef<HTMLInputElement | null>(null);
  const galRef = useRef<HTMLInputElement | null>(null);
  const audRef = useRef<HTMLInputElement | null>(null);

  const set = <K extends keyof WizardInput>(k: K, v: WizardInput[K]) => setW((s) => ({ ...s, [k]: v }));
  const brand = BRANDS.find((b) => b.name === w.make) ?? null;

  const years = Array.from({ length: CURRENT_YEAR - 1989 }, (_, i) => CURRENT_YEAR - 1 - i); // last year down to 1990
  const filteredBrands: Brand[] = brandQuery
    ? BRANDS.filter((b) => b.name.toLowerCase().includes(brandQuery.toLowerCase()))
    : BRANDS;

  function addDtc() {
    const code = dtcDraft.trim().toUpperCase();
    if (!DTC_RE.test(code)) return;
    if (!w.dtcCodes.includes(code)) set("dtcCodes", [...w.dtcCodes, code]);
    setDtcDraft("");
  }

  function pickPhoto(f: File) {
    const url = URL.createObjectURL(f);
    if (w.photoUrl) URL.revokeObjectURL(w.photoUrl);
    setW((s) => ({ ...s, photo: f, photoUrl: url }));
  }

  async function importAudio(f: File) {
    setAudioErr(null);
    try {
      const wav = await toWav(f);
      setW((s) => ({ ...s, audio: wav, audioName: wav.name }));
    } catch {
      setAudioErr(t("run.error"));
    }
  }

  function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setAudioErr(t("run.error"));
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then(async (stream) => {
        const rec = new MediaRecorder(stream);
        const parts: BlobPart[] = [];
        rec.ondataavailable = (e) => parts.push(e.data);
        rec.onstop = async () => {
          stream.getTracks().forEach((tr) => tr.stop());
          const blob = new Blob(parts, { type: rec.mimeType || "audio/webm" });
          try {
            const wav = await toWav(new File([blob], `clip-${Date.now()}.webm`));
            setW((s) => ({ ...s, audio: wav, audioName: wav.name }));
          } catch {
            setAudioErr(t("run.error"));
          }
        };
        recorder.current = rec;
        rec.start();
        setRecSecs(0);
        setRecording(true);
        // 10 s clip: auto-stop at 10 s
        let s = 0;
        const iv = setInterval(() => {
          s += 1;
          setRecSecs(s);
          if (s >= 10) {
            clearInterval(iv);
            rec.stop();
            setRecording(false);
          }
        }, 1000);
      })
      .catch(() => setAudioErr(t("run.error")));
  }

  function stopRecording() {
    recorder.current?.stop();
    setRecording(false);
  }

  const canContinue = step !== 1 || w.make !== "";

  // slide-to-launch (design 10)
  const onSlideMove = useCallback((clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const knob = 48;
    const pos = (clientX - r.left - knob / 2) / (r.width - knob);
    setSlide(Math.max(0, Math.min(1, pos)));
  }, []);

  function launch() {
    onLaunch({ ...w, audioContext: w.audio ? w.audioContext : "" });
  }

  const stepLabels = [t("wiz.step1"), t("wiz.step2"), t("wiz.step3"), t("wiz.step4"), t("wiz.step5")];

  return (
    <div className="fixed inset-0 z-40 mx-auto flex h-full max-w-md flex-col bg-background/95 backdrop-blur-sm">
      <img src="/bg_content.png" alt="" className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover" />

      {/* header + progress */}
      <div className="px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={step > 1 ? () => setStep((s) => s - 1) : onCancel}
            className="elev-1 flex size-10 items-center justify-center rounded-full border border-border/50 bg-secondary/40 text-foreground/85"
            aria-label={step > 1 ? t("wiz.back") : "close"}
          >
            {step > 1 ? <ChevronLeft className="size-5" /> : <X className="size-5" />}
          </button>
          <h2 className="flex-1 text-center text-lg font-extrabold tracking-tight">{t("wiz.title")}</h2>
          <div className="w-10" />
        </div>
        <div className="mt-3 flex gap-1.5">
          {stepLabels.map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-1.5 flex-1 rounded-full transition-colors",
                i + 1 < step || (i + 1 === step && step === 5) ? "bg-primary" : i + 1 === step ? "bg-primary/50" : "bg-border/60",
              )}
            />
          ))}
        </div>
        <div className="mt-1.5 flex items-baseline justify-between font-mono">
          <span className="text-xs font-bold text-primary">
            0{step} <span className="text-muted-foreground">/ 05</span>
          </span>
          <span className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{stepLabels[step - 1]}</span>
        </div>
      </div>

      {/* step content */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 pb-4 pt-2">
        {step === 1 && (
          <>
            <section className="glow-cyan rounded-2xl border border-primary/20 bg-card/70 p-4">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.brand")}</p>
              {brand ? (
                <div className="mt-3 flex items-center gap-3">
                  <div className="flex size-12 items-center justify-center rounded-xl bg-secondary/60 font-mono text-lg font-extrabold text-primary">
                    {brand.name.slice(0, 2)}
                  </div>
                  <p className="flex-1 text-xl font-extrabold">{brand.name}</p>
                  <Button variant="outline" className="h-9 gap-1.5 text-sm text-primary" onClick={() => { set("make", ""); set("model", ""); setBrandQuery(""); }}>
                    {t("wiz.change")} ⇄
                  </Button>
                </div>
              ) : (
                <>
                  <div className="relative mt-3">
                    <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="h-10 pl-9"
                      placeholder={t("wiz.searchBrand")}
                      value={brandQuery}
                      onChange={(e) => setBrandQuery(e.target.value)}
                    />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-primary">
                      {filteredBrands.length} {t("wiz.brands")}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {filteredBrands.map((b) => (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() => { set("make", b.name); set("model", ""); }}
                        className="flex flex-col items-center gap-1.5 rounded-xl border border-border/40 bg-secondary/30 px-1 py-2.5 transition-all hover:border-primary/40"
                      >
                        <span className="flex size-10 items-center justify-center rounded-lg bg-background/60 font-mono text-sm font-extrabold text-primary">
                          {b.name.slice(0, 2)}
                        </span>
                        <span className="text-[11px] font-medium text-foreground/85">{b.name}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {brand && (
                <>
                  <p className="mt-4 font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
                    {t("wiz.model")} · {brand.name.toUpperCase()}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {brand.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => set("model", m)}
                        className={cn(
                          "rounded-full border px-3 py-1 text-[12px] font-medium transition-all",
                          w.model === m ? "border-primary bg-primary/15 text-primary glow-cyan" : "border-border/50 text-foreground/80 hover:border-border",
                        )}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <Input
                    className="mt-2 h-9 text-xs"
                    placeholder={t("wiz.otherModel")}
                    value={w.model}
                    onChange={(e) => set("model", e.target.value)}
                  />
                </>
              )}
            </section>

            <section className="rounded-2xl border border-border/50 bg-card/60 p-4">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.year")}</p>
              <div ref={yearsRef} className="mt-2 flex gap-1.5 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" }}>
                {years.map((y) => (
                  <button
                    key={y}
                    type="button"
                    onClick={() => {
                      set("year", String(y));
                      const el = yearsRef.current?.querySelector<HTMLElement>(`[data-year="${y}"]`);
                      el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
                    }}
                    data-year={y}
                    className={cn(
                      "shrink-0 rounded-xl px-3 py-2 font-mono text-sm font-bold tabular-nums transition-all",
                      w.year === String(y) ? "border-2 border-primary bg-primary/10 text-primary glow-cyan" : "border border-border/40 text-foreground/70",
                    )}
                  >
                    {y}
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-border/50 bg-card/60 p-4">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.mileage")}</p>
              <div className="mt-2 flex items-center gap-2">
                <Input
                  className="h-10 flex-1 font-mono text-sm"
                  placeholder="85000"
                  inputMode="numeric"
                  value={w.mileage}
                  onChange={(e) => set("mileage", e.target.value.replace(/\D/g, "").slice(0, 7))}
                />
                <span className="text-sm text-muted-foreground">{t("wiz.km")}</span>
              </div>
            </section>
          </>
        )}

        {step === 2 && (
          <>
            <section className="rounded-2xl border border-border/50 bg-card/60 p-4">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.symptom")}</p>
              <Textarea
                className="mt-2 min-h-[88px] resize-none text-sm"
                placeholder={t("wiz.symptomPh")}
                value={w.symptoms}
                onChange={(e) => set("symptoms", e.target.value)}
              />
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-border/40 bg-secondary/30 p-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
                  <AlertTriangle className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{t("wiz.flashing")}</p>
                  <p className="text-[12px] text-muted-foreground">{t("wiz.flashingDesc")}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={w.flashing}
                  onClick={() => set("flashing", !w.flashing)}
                  className={cn(
                    "relative h-6 w-11 shrink-0 rounded-full transition-colors",
                    w.flashing ? "bg-primary" : "bg-border",
                  )}
                >
                  <span
                    className={cn(
                      "absolute top-0.5 size-5 rounded-full bg-background transition-all",
                      w.flashing ? "left-[22px]" : "left-0.5",
                    )}
                  />
                </button>
              </div>
            </section>

            <section className="glow-amber rounded-2xl border border-warning/25 bg-card/60 p-4">
              <div className="flex items-center justify-between">
                <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.obd")}</p>
                <Zap className="size-4 text-warning" />
              </div>
              <div className="mt-3 flex gap-2">
                <Input
                  className="h-11 flex-1 font-mono text-sm uppercase"
                  placeholder={t("wiz.obdPh")}
                  value={dtcDraft}
                  onChange={(e) => setDtcDraft(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === "Enter" && addDtc()}
                />
                <Button className="grad-cta h-11 gap-1.5 text-primary-foreground" variant="secondary" onClick={addDtc} disabled={!DTC_RE.test(dtcDraft.trim().toUpperCase())}>
                  <Plus className="size-4" /> {t("wiz.add")}
                </Button>
              </div>
              <p className="mt-2 text-[12px] text-muted-foreground">{t("wiz.obdHint")}</p>
              {w.dtcCodes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {w.dtcCodes.map((c) => (
                    <span key={c} className="chip-in flex items-center gap-1.5 rounded-full border border-warning/50 bg-warning/10 px-3 py-1 font-mono text-[12px] font-bold">
                      {c}
                      <button type="button" onClick={() => set("dtcCodes", w.dtcCodes.filter((x) => x !== c))} aria-label={`remove ${c}`} className="text-muted-foreground hover:text-foreground">
                        <X className="size-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-primary/20 bg-card/60 p-4">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.measures")}</p>
              <p className="mt-1 text-[12px] text-muted-foreground">{t("wiz.measuresHint")}</p>
              {[
                { key: "measureOff" as const, label: t("wiz.off"), offMode: true },
                { key: "measureRun" as const, label: t("wiz.run"), offMode: false },
              ].map(({ key, label, offMode }) => {
                const val = w[key];
                const hint = offMode ? voltHint(w.measureOff, "") : voltHint("", w.measureRun);
                return (
                  <div key={key} className="mt-3 rounded-xl border border-border/40 bg-secondary/25 p-3">
                    <div className="flex items-center gap-2">
                      <p className="flex-1 text-sm font-bold">{label}</p>
                      <Input
                        className="h-9 w-24 text-center font-mono text-sm"
                        placeholder="12.1"
                        inputMode="decimal"
                        value={val}
                        onChange={(e) => set(key, e.target.value.replace(/[^0-9.,]/g, "").slice(0, 5))}
                      />
                      <span className="text-sm text-muted-foreground">V</span>
                    </div>
                    <div className="relative mt-2 h-1.5 rounded-full bg-border/50">
                      <span className="absolute inset-y-0 left-[28%] right-[40%] rounded-full bg-success/30" />
                      {hint && (
                        <span
                          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background"
                          style={{ left: `${Math.max(2, Math.min(98, hint.pos * 100))}%`, backgroundColor: "currentColor", color: "inherit" }}
                        />
                      )}
                    </div>
                    {hint && <p className={cn("mt-1.5 text-[12px] font-semibold", hint.cls)}>{t(hint.label)}</p>}
                  </div>
                );
              })}
            </section>
          </>
        )}

        {step === 3 && (
          <>
            <section className="glow-cyan rounded-2xl border border-primary/20 bg-card/70 p-4">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.photo")}</p>
              {w.photo ? (
                <div className="relative mt-3">
                  <img src={w.photoUrl} alt="tableau de bord" className="max-h-56 w-full rounded-xl object-cover" />
                  <button
                    type="button"
                    onClick={() => {
                      if (w.photoUrl) URL.revokeObjectURL(w.photoUrl);
                      setW((s) => ({ ...s, photo: null, photoUrl: undefined }));
                    }}
                    className="absolute -right-2 -top-2 flex size-7 items-center justify-center rounded-full bg-destructive text-background elev-1"
                    aria-label="remove photo"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ) : (
                <div className="mt-3 flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-primary/40 px-4 py-8 text-center">
                  <ImageIcon className="size-8 text-primary" />
                  <p className="max-w-[26ch] text-[12px] leading-snug text-muted-foreground">{t("wiz.photoHint")}</p>
                </div>
              )}
              <div className="mt-3 flex gap-2">
                <Button className="grad-cta h-10 flex-1 gap-2 text-primary-foreground" variant="secondary" onClick={() => camRef.current?.click()}>
                  <Mic className="hidden" /> <Zap className="size-4" /> {t("wiz.camera")}
                </Button>
                <Button variant="outline" className="h-10 flex-1 gap-2 text-primary" onClick={() => galRef.current?.click()}>
                  <ImageIcon className="size-4" /> {t("wiz.gallery")}
                </Button>
              </div>
            </section>

            <section className="glow-amber rounded-2xl border border-warning/25 bg-card/60 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.whichLights")}</p>
                  <p className="mt-1 text-[12px] text-muted-foreground">{t("wiz.lightsHint")}</p>
                </div>
                {w.lightCodes.length > 0 && (
                  <span className="rounded-full border border-destructive/50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-destructive">
                    {w.lightCodes.length} {t("wiz.selected")}
                  </span>
                )}
              </div>
              <div className="mt-4 grid grid-cols-5 gap-x-1 gap-y-4">
                {TAP_LIGHTS.map((l) => {
                  const on = w.lightCodes.includes(l.code);
                  const Icon = LIGHT_ICONS[l.code] ?? Lightbulb;
                  const col = l.colour === "red" ? "text-destructive" : "text-warning";
                  return (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => set("lightCodes", on ? w.lightCodes.filter((c) => c !== l.code) : [...w.lightCodes, l.code])}
                      className={cn(
                        "relative flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2 transition-all",
                        on && (l.colour === "red" ? "glow-red rounded-2xl bg-destructive/10" : "glow-amber rounded-2xl bg-warning/10"),
                      )}
                    >
                      <span
                        className={cn(
                          "flex size-12 items-center justify-center rounded-full border-2 transition-all",
                          on ? (l.colour === "red" ? "border-destructive bg-destructive/15" : "border-warning bg-warning/15") : "border-border/50 text-muted-foreground",
                          on && col,
                        )}
                      >
                        <Icon className="size-5.5" />
                      </span>
                      <span className={cn("max-w-[56px] truncate text-[10.5px] font-medium", on ? "text-foreground" : "text-muted-foreground")}>
                        {l.name}
                      </span>
                      {on && (
                        <span className={cn("absolute -right-0.5 -top-0.5 flex size-4.5 items-center justify-center rounded-full", l.colour === "red" ? "bg-destructive" : "bg-warning")}>
                          <Check className="size-3 text-background" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {w.lightCodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => set("lightCodes", [])}
                  className="mt-3 flex items-center gap-1.5 rounded-full border border-border/60 px-3 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" /> {t("wiz.clear")}
                </button>
              )}
            </section>
          </>
        )}

        {step === 4 && (
          <section className="glow-violet rounded-2xl border border-violet/30 bg-card/60 p-4">
            <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.sound")}</p>
            <p className="mt-1 text-[12px] text-muted-foreground">{t("wiz.soundHint")}</p>

            {w.audio && !recording ? (
              <div className="chip-in mt-4 flex items-center gap-3 rounded-xl border border-border/40 bg-secondary/30 p-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-violet/20 text-violet">
                  <AudioLines className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{w.audioName}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {w.audioContext === "idle" ? t("wiz.ctxIdle") : w.audioContext === "start-up" ? t("wiz.ctxStart") : w.audioContext === "braking" ? t("wiz.ctxBrake") : "—"}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setW((s) => ({ ...s, audio: null, audioName: undefined }))}
                  className="flex size-7 items-center justify-center rounded-full bg-secondary text-muted-foreground hover:text-foreground"
                  aria-label="remove audio"
                >
                  <X className="size-4" />
                </button>
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-3">
                <button
                  type="button"
                  onClick={recording ? stopRecording : startRecording}
                  className={cn(
                    "flex size-16 shrink-0 items-center justify-center rounded-full elev-2 transition-all",
                    recording ? "bg-destructive text-background stop-pulse" : "grad-cta text-background",
                  )}
                  aria-label={recording ? t("wiz.stop") : t("wiz.record")}
                >
                  {recording ? <Square className="size-6" /> : <Mic className="size-7" />}
                </button>
                <div className="flex-1">
                  <p className={cn("font-mono text-lg font-bold tabular-nums", recording ? "text-destructive" : "text-muted-foreground")}>
                    {recording ? `${recSecs}s / 10s` : "--"}
                  </p>
                  <p className="text-[12px] text-muted-foreground">{recording ? t("wiz.stop") : t("wiz.record")}</p>
                </div>
              </div>
            )}

            <Button variant="outline" className="mt-3 h-9 w-full gap-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => audRef.current?.click()}>
              <AudioLines className="size-4" /> {t("wiz.uploadAudio")}
            </Button>
            {audioErr && <p className="mt-2 text-[12px] text-destructive">{audioErr}</p>}

            <p className="mt-4 font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("wiz.ctx")}</p>
            <div className="mt-2 flex gap-2">
              {(["idle", "start-up", "braking"] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => set("audioContext", c)}
                  className={cn(
                    "flex-1 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-all",
                    w.audioContext === c ? "border-primary bg-primary/15 text-primary" : "border-border/50 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {c === "idle" ? t("wiz.ctxIdle") : c === "start-up" ? t("wiz.ctxStart") : t("wiz.ctxBrake")}
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 5 && (
          <>
            <ReviewRow icon={Car} label={t("wiz.review.vehicle")} ok={w.make !== ""}>
              {w.make ? `${w.make} ${w.model}${w.year ? ` ${w.year}` : ""}${w.mileage ? ` · ${w.mileage} ${t("wiz.km")}` : ""}` : "—"}
            </ReviewRow>
            <ReviewRow icon={Lightbulb} label={t("wiz.review.what")} ok={w.symptoms !== "" || w.dtcCodes.length > 0 || w.flashing}>
              <span className="space-y-1">
                {w.symptoms && <span>{w.symptoms}</span>}
                {(w.measureOff || w.measureRun) && (
                  <span className="block text-primary">
                    {w.measureOff && `${w.measureOff} V ${t("wiz.off").toLowerCase()}`}
                    {w.measureOff && w.measureRun ? ", " : ""}
                    {w.measureRun && `${w.measureRun} V ${t("wiz.run").toLowerCase()}`}
                  </span>
                )}
                {w.dtcCodes.length > 0 && (
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {w.dtcCodes.map((c) => (
                      <span key={c} className="rounded-full border border-border px-2 py-0.5 font-mono text-[11px]">{c}</span>
                    ))}
                  </span>
                )}
              </span>
            </ReviewRow>
            <ReviewRow icon={Zap} label={t("wiz.review.lights")} ok={w.lightCodes.length > 0 || w.photo !== null}>
              {w.lightCodes.length > 0 ? (
                <span className="flex flex-wrap gap-1.5">
                  {w.lightCodes.map((c) => {
                    const l = TAP_LIGHTS.find((x) => x.code === c);
                    const Icon = LIGHT_ICONS[c] ?? Lightbulb;
                    return (
                      <span key={c} className={cn("flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium", l?.colour === "red" ? "border-destructive/50 text-destructive" : "border-warning/50 text-warning")}>
                        <Icon className="size-3" /> {l?.name ?? c}
                      </span>
                    );
                  })}
                </span>
              ) : (
                <span>{w.photo ? t("wiz.photo") : "—"}</span>
              )}
            </ReviewRow>
            <ReviewRow icon={AudioLines} label={`${t("wiz.review.sound")} · ${w.audio ? (w.audioContext === "idle" ? t("wiz.ctxIdle").toUpperCase() : w.audioContext === "start-up" ? t("wiz.ctxStart").toUpperCase() : t("wiz.ctxBrake").toUpperCase()) : ""}`} ok={w.audio !== null}>
              {w.audio ? w.audioName : t("wiz.noSound")}
            </ReviewRow>

            {/* slide to launch */}
            <div
              ref={trackRef}
              className="relative mt-6 h-14 touch-none select-none overflow-hidden rounded-full border border-primary/40 bg-secondary/30"
              onPointerDown={(e) => {
                (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
                setDragging(true);
                onSlideMove(e.clientX);
              }}
              onPointerMove={(e) => {
                if (e.buttons === 1) onSlideMove(e.clientX);
              }}
              onPointerUp={() => {
                setDragging(false);
                if (slide >= 0.92) launch();
                else setSlide(0);
              }}
            >
              <div className="absolute inset-y-0 left-0 bg-primary/10" style={{ width: `${slide * 100}%` }} />
              <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 font-mono text-sm font-bold uppercase tracking-[0.2em] text-muted-foreground">
                {t("wiz.slide")}
              </span>
              <div
                className={cn(
                  "grad-cta absolute top-1/2 flex size-12 -translate-y-1/2 items-center justify-center rounded-full text-background elev-2",
                  !dragging && "transition-[left] duration-200",
                )}
                style={{ left: `calc(${slide} * (100% - 48px) + 4px)` }}
              >
<Car className="size-5" />
              </div>
            </div>
            <button type="button" onClick={launch} className="mx-auto mt-2 block text-[11px] font-medium text-primary/80 underline-offset-2 hover:underline">
              {t("wiz.continue")} →
            </button>
          </>
        )}
      </div>

      {/* footer CTA (steps 1-4) */}
      {step < 5 && (
        <div className="shrink-0 border-t border-border/40 bg-background/85 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-md">
          <Button className="grad-cta h-13 w-full gap-2 text-base font-extrabold text-primary-foreground" variant="secondary" disabled={!canContinue} onClick={() => setStep((s) => s + 1)}>
            → {t("wiz.continue")}
          </Button>
        </div>
      )}

      {/* hidden inputs */}
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) pickPhoto(f); e.target.value = ""; }} />
      <input ref={galRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) pickPhoto(f); e.target.value = ""; }} />
      <input ref={audRef} type="file" accept="audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importAudio(f); e.target.value = ""; }} />
    </div>
  );
}

function ReviewRow({ icon: Icon, label, ok, children }: { icon: typeof Car; label: string; ok: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border/50 bg-card/60 p-3.5">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary/50 text-primary">
        <Icon className="size-5" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
        <div className="text-[13px] leading-snug text-foreground/90">{children}</div>
      </div>
      {ok && (
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-success">
          <Check className="size-3 text-background" />
        </span>
      )}
    </div>
  );
}
