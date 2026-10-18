// Screen 03/04 — home: hero (corpus stats + New diagnosis CTA), how-it-works,
// workshop-mode persona switch, model picker (gear).
import { useEffect, useState } from "react";
import { Activity, Car, Eye, Gauge, ListChecks, Settings2, Wrench, X } from "lucide-react";
import type { Persona } from "@/i18n";
import { backendHealth } from "@/lib/api";
import type { ModelsResponse, Role } from "@/lib/api";
import { CORPUS } from "@/data/stats";
import { cn } from "@/lib/utils";
import ModelPicker from "./ModelPicker";

type T = (k: string) => string;

function Stat({ icon: Icon, value, label, cls }: { icon: typeof Car; value: number; label: string; cls: string }) {
  return (
    <div className="flex flex-1 flex-col items-center gap-1 rounded-xl border border-border/40 bg-secondary/30 px-2 py-3">
      <Icon className={cn("size-4.5", cls)} />
      <p className="font-mono text-2xl font-extrabold tabular-nums">{value}</p>
      <p className="text-[11px] text-muted-foreground">{label}</p>
    </div>
  );
}

export default function Home({
  t,
  persona,
  onPersona,
  models,
  onOpenModels,
  onModelPick,
  onNew,
}: {
  t: T;
  persona: Persona;
  onPersona: (p: Persona) => void;
  models: ModelsResponse | null;
  onOpenModels: () => void;
  onModelPick: (role: Role, model: string) => void;
  onNew: () => void;
}) {
  const [online, setOnline] = useState<boolean | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    backendHealth()
      .then(() => setOnline(true))
      .catch(() => setOnline(false));
  }, []);

  return (
    <div className="relative mx-auto flex h-full max-w-md flex-col overflow-y-auto pb-6">
      <img src="/bg_section.png" alt="" className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover" />

      {/* header */}
      <header className="px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-2.5">
          <img src="/underhood_emblem.png" alt="UnderHood" className="glow-cyan size-9 rounded-xl object-cover" />
          <div className="leading-tight">
            <h1 className="text-[15px] font-extrabold tracking-tight">{t("app.name")}</h1>
            <p className="text-[11px] text-muted-foreground">{t("app.tagline")}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <span
              className={cn(
                "size-2 rounded-full",
                online === null && "bg-muted-foreground",
                online === true && "bg-success",
                online === false && "bg-destructive",
              )}
              title={online ? "backend" : "offline"}
            />
            <button
              type="button"
              onClick={() => {
                onOpenModels();
                setPickerOpen(true);
              }}
              className="elev-1 flex size-9 items-center justify-center rounded-xl border border-border/60 bg-secondary/40 text-muted-foreground transition-colors hover:text-foreground"
              aria-label={t("mod.title")}
            >
              <Settings2 className="size-4.5" />
            </button>
          </div>
        </div>
      </header>

      {/* hero */}
      <div className="px-4">
        <div className="glow-cyan relative overflow-hidden rounded-3xl border border-primary/25 bg-card/70 p-5">
          <button
            type="button"
            onClick={() => onPersona(persona === "driver" ? "mechanic" : "driver")}
            className="mb-4 flex items-center gap-1.5 rounded-full border border-warning/50 bg-warning/10 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wide text-warning"
          >
            <Wrench className="size-3.5" />
            {t("home.workshop")}
            <span className="text-[10px]">⇄</span>
          </button>

          <h2 className="text-3xl font-black leading-tight tracking-tight">{t("home.headline")}</h2>
          <p className="mt-2 max-w-[34ch] text-[13px] leading-relaxed text-muted-foreground">{t("home.sub")}</p>

          {/* gauge */}
          <div className="relative mx-auto mt-4 flex h-36 w-full max-w-[260px] items-end justify-center">
            <svg viewBox="0 0 200 110" className="w-full" aria-hidden>
              <defs>
                <linearGradient id="gauge" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="oklch(0.82 0.13 195)" />
                  <stop offset="100%" stopColor="oklch(0.62 0.22 295)" />
                </linearGradient>
              </defs>
              <path d="M 18 100 A 82 82 0 0 1 182 100" fill="none" stroke="oklch(0.3 0.05 270 / 0.6)" strokeWidth="10" strokeLinecap="round" />
              <path d="M 18 100 A 82 82 0 0 1 182 100" fill="none" stroke="url(#gauge)" strokeWidth="10" strokeLinecap="round" strokeDasharray="380 999" />
              {Array.from({ length: 11 }, (_, i) => {
                const a = Math.PI + (i / 10) * Math.PI;
                const x1 = 100 + Math.cos(a) * 66;
                const y1 = 100 + Math.sin(a) * 66;
                const x2 = 100 + Math.cos(a) * 74;
                const y2 = 100 + Math.sin(a) * 74;
                return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="oklch(0.66 0.03 265 / 0.5)" strokeWidth="2" />;
              })}
              <line x1="100" y1="100" x2="152" y2="42" stroke="oklch(0.82 0.13 195)" strokeWidth="3" strokeLinecap="round" />
              <circle cx="100" cy="100" r="5" fill="oklch(0.95 0.01 260)" />
            </svg>
            <div className="absolute bottom-0 left-0 right-0 text-center">
              <p className="font-mono text-4xl font-extrabold tabular-nums tracking-tight">
                {CORPUS.manuals.toLocaleString("fr-FR").replace(/\u202f/g, " ")}
              </p>
              <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">{t("home.manuals")}</p>
            </div>
          </div>

          <div className="mt-4 flex gap-2">
            <Stat icon={Car} value={CORPUS.brands} label={t("home.brands")} cls="text-primary" />
            <Stat icon={Activity} value={CORPUS.lights} label={t("home.lights")} cls="text-warning" />
            <Stat icon={Gauge} value={CORPUS.sounds} label={t("home.sounds")} cls="text-success" />
          </div>
        </div>

        <button
          type="button"
          onClick={onNew}
          className="grad-cta elev-2 mt-4 flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-lg font-extrabold text-background transition-transform active:scale-[0.99]"
        >
          <Gauge className="size-5" />
          {t("home.new")}
        </button>
      </div>

      {/* how it works */}
      <div className="mt-6 px-4">
        <p className="font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">{t("home.how")}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {[
            { n: "01", icon: ListChecks, title: t("home.h1t"), desc: t("home.h1d"), cls: "text-primary", border: "border-primary/30" },
            { n: "02", icon: Eye, title: t("home.h2t"), desc: t("home.h2d"), cls: "text-warning", border: "border-warning/25" },
            { n: "03", icon: Activity, title: t("home.h3t"), desc: t("home.h3d"), cls: "text-primary", border: "border-primary/30" },
            { n: "04", icon: Wrench, title: t("home.h4t"), desc: t("home.h4d"), cls: "text-success", border: "border-success/25" },
          ].map((s) => (
            <div key={s.n} className={cn("rounded-2xl border bg-card/60 p-3.5", s.border)}>
              <div className="flex items-start justify-between">
                <div className={cn("flex size-10 items-center justify-center rounded-xl bg-secondary/50", s.cls)}>
                  <s.icon className="size-5" />
                </div>
                <span className="font-mono text-sm font-bold text-primary/70">{s.n}</span>
              </div>
              <p className="mt-2.5 font-bold">{s.title}</p>
              <p className="mt-1 text-[12px] leading-snug text-muted-foreground">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {pickerOpen && (
        <ModelPicker t={t} models={models} onPick={onModelPick} onRefresh={onOpenModels} onClose={() => setPickerOpen(false)} />
      )}
    </div>
  );
}

export function PickerClose({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex size-8 items-center justify-center rounded-full bg-secondary/60 text-muted-foreground hover:text-foreground"
      aria-label="close"
    >
      <X className="size-4" />
    </button>
  );
}
