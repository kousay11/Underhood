import { AudioLines, AlertTriangle, CheckCircle2, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { AudioLabel } from "@/lib/api";
import { cn } from "@/lib/utils";

export const AUDIO_LABEL_FR: Record<string, string> = {
  bad_ignition: "allumage défaillant",
  dead_battery: "batterie faible / morte",
  low_oil: "niveau d'huile bas",
  normal_brakes: "freinage normal",
  normal_engine_idle: "ralenti normal",
  normal_engine_startup: "démarrage normal",
  power_steering: "anomalie direction assistée",
  serpentine_belt: "courroie d'accessoires",
  worn_out_brakes: "freins usés",
};

const SYSTEM_FR: Record<string, string> = {
  ignition: "allumage",
  electrical: "électricité",
  lubrication: "lubrification",
  brakes: "freinage",
  engine: "moteur",
  steering: "direction assistée",
  accessory_drive: "courroie / accessoires",
  unknown: "inconnu",
};

export function AudioCard({ a }: { a: AudioLabel }) {
  const fr = AUDIO_LABEL_FR[a.label] ?? a.label;
  const confTier = a.confidence >= 0.75 ? "success" : a.confidence >= 0.4 ? "warning" : "secondary";

  return (
    <Card className={cn("border-0", a.is_abnormal ? "bg-warning/12" : "bg-secondary/50")}>
      <CardContent className="space-y-2.5 p-3.5">
        <div className="flex items-center gap-2">
          <AudioLines className={cn("size-4 shrink-0", a.is_abnormal ? "text-warning" : "text-success")} />
          <p className="text-[13px] font-semibold">Son moteur : {fr}</p>
          <Badge variant={confTier} className="ml-auto">
            {(a.confidence * 100).toFixed(0)}%
          </Badge>
        </div>

        {/* top-3 probabilities */}
        <div className="space-y-1.5" aria-label="Probabilités par classe">
          {a.top3.map((t, i) => (
            <div key={t.label} className="flex items-center gap-2">
              <span
                className={cn(
                  "w-36 truncate text-[11px] sm:w-44",
                  i === 0 ? "font-semibold text-foreground" : "text-muted-foreground",
                )}
              >
                {AUDIO_LABEL_FR[t.label] ?? t.label}
              </span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className={cn(
                    "block h-full rounded-full",
                    i === 0 ? (a.is_abnormal ? "bg-warning" : "bg-success") : "bg-foreground/25",
                  )}
                  style={{ width: `${Math.max(3, t.confidence * 100)}%` }}
                />
              </span>
              <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                {(t.confidence * 100).toFixed(0)}%
              </span>
            </div>
          ))}
        </div>

        <p className="text-xs text-muted-foreground">
          Système concerné :{" "}
          <span className="font-medium text-foreground/80">{SYSTEM_FR[a.system] ?? a.system}</span>
          {a.confidence < 0.4 && <span className="text-warning"> · confiance faible, indice uniquement</span>}
        </p>

        {a.is_abnormal ? (
          <p className="flex items-center gap-1.5 text-xs font-medium text-warning">
            <AlertTriangle className="size-3.5" /> bruit anormal détecté — pris en compte dans le diagnostic
          </p>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-success/90">
            <CheckCircle2 className="size-3.5" /> bruit dans la norme
          </p>
        )}

        <details open className="group/d">
          <summary className="flex cursor-pointer list-none items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3 transition-transform duration-200 group-open/d:rotate-90" />
            Comment l’analyse audio fonctionne
          </summary>
          <div className="mt-1.5 space-y-1.5 text-[11px] leading-relaxed text-muted-foreground">
            <p>
              Votre enregistrement est analysé par un modèle <b className="text-foreground/80">AST</b> (Audio
              Spectrogram Transformer) fine-tuné sur 9 classes de sons automobiles : moteur, démarreur,
              batterie, courroie, freins, direction, allumage, huile.
            </p>
            <p>
              L’audio est découpé en fenêtres sonores de 10 s (pas de 5 s) et les probabilités des fenêtres
              sont moyennées — c’est la confiance affichée.
            </p>
            <p>
              Le traitement est <b className="text-foreground/80">local</b> sur cette machine : l’audio ne
              quitte jamais l’appareil.
            </p>
            <p>
              À considérer comme un indice : un clip court, bruyant ou atypique réduit la fiabilité — le
              texte et les voyants priment.
            </p>
          </div>
        </details>
      </CardContent>
    </Card>
  );
}
