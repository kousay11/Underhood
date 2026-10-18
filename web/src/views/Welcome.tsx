// Screen 01/02 — welcome: FR/EN switch, emblem, persona choice (driver / mechanic).
import { Circle, Car, Wrench, type LucideIcon } from "lucide-react";
import type { Lang, Persona } from "@/i18n";
import { cn } from "@/lib/utils";

type T = (k: string) => string;

function LangSwitch({ lang, onLang }: { lang: Lang; onLang: (l: Lang) => void }) {
  return (
    <div className="flex items-center rounded-full border border-border/60 bg-secondary/40 p-1">
      {(["fr", "en"] as Lang[]).map((l) => (
        <button
          type="button"
          key={l}
          onClick={() => onLang(l)}
          className={cn(
            "rounded-full px-4 py-1.5 font-mono text-sm font-bold uppercase tracking-wide transition-colors",
            lang === l ? "grad-cta text-background" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function PersonaCard({
  icon,
  kicker,
  kickerCls,
  title,
  desc,
  bullets,
  selected,
  onClick,
}: {
  icon: LucideIcon;
  kicker: string;
  kickerCls: string;
  title: string;
  desc: string;
  bullets: string[];
  selected: boolean;
  onClick: () => void;
}) {
  const Icon = icon;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "chip-in w-full rounded-2xl border bg-card/80 p-4 text-left transition-all",
        selected ? "border-primary/60 glow-cyan" : "border-border/50 hover:border-border",
      )}
    >
      <div className="flex items-start gap-3">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary/60 text-muted-foreground">
          <Icon className="size-6" />
        </div>
        <div className="min-w-0 flex-1">
          <p className={cn("font-mono text-[11px] font-bold uppercase tracking-[0.14em]", kickerCls)}>{kicker}</p>
          <p className="text-lg font-bold leading-tight">{title}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{desc}</p>
        </div>
        <Circle className={cn("mt-1 size-5 shrink-0", selected ? "fill-primary text-primary" : "text-muted-foreground/50")} />
      </div>
      <ul className="mt-3 space-y-1 pl-14">
        {bullets.map((b) => (
          <li key={b} className="text-[13px] text-muted-foreground">
            · {b}
          </li>
        ))}
      </ul>
    </button>
  );
}

export default function Welcome({
  t,
  lang,
  onLang,
  onPick,
}: {
  t: T;
  lang: Lang;
  onLang: (l: Lang) => void;
  onPick: (p: Persona) => void;
}) {
  return (
    <div className="relative mx-auto flex h-full max-w-md flex-col overflow-y-auto">
      {/* background (assets/bg_title.png) */}
      <img src="/bg_title.png" alt="" className="pointer-events-none fixed inset-0 -z-10 h-full w-full object-cover" />

      <div className="flex justify-end px-4 pt-[max(1rem,env(safe-area-inset-top))]">
        <LangSwitch lang={lang} onLang={onLang} />
      </div>

      <div className="flex flex-1 flex-col items-center px-5 pb-8 pt-6 text-center">
        <img src="/underhood_emblem.png" alt="UnderHood" className="glow-cyan size-28 rounded-full object-cover" />
        <p className="mt-4 font-mono text-sm font-bold uppercase tracking-[0.5em] text-primary">UnderHood</p>
        <h1 className="mt-1 text-4xl font-black tracking-tight">{t("welcome.who") === "QUI ÊTES-VOUS ?" ? "Bienvenue" : "Welcome"}</h1>
        <p className="mt-3 max-w-[30ch] text-[14px] leading-relaxed text-muted-foreground">{t("welcome.tagline")}</p>

        <p className="mt-7 self-start font-mono text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">
          {t("welcome.who")}
        </p>
        <div className="mt-3 w-full space-y-3">
          <PersonaCard
            icon={Car}
            kicker={t("welcome.driver.kicker")}
            kickerCls="text-primary"
            title={t("welcome.driver.title")}
            desc={t("welcome.driver.desc")}
            bullets={[t("welcome.driver.b1"), t("welcome.driver.b2"), t("welcome.driver.b3")]}
            selected={false}
            onClick={() => onPick("driver")}
          />
          <PersonaCard
            icon={Wrench}
            kicker={t("welcome.mech.kicker")}
            kickerCls="text-warning"
            title={t("welcome.mech.title")}
            desc={t("welcome.mech.desc")}
            bullets={[t("welcome.mech.b1"), t("welcome.mech.b2"), t("welcome.mech.b3")]}
            selected={false}
            onClick={() => onPick("mechanic")}
          />
        </div>
      </div>
    </div>
  );
}
