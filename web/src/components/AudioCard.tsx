// Engine-sound result (the AST label) — data: report.mechanic.perception.audio (US6).
import { AudioLines, AlertTriangle, CheckCircle2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { PerceptionAudio } from "@/lib/report";

export type AudioResult = PerceptionAudio;

const LABEL_FR: Record<string, string> = {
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

export function AudioCard({ a }: { a: AudioResult }) {
  const fr = (l: string) => LABEL_FR[l] ?? l;
  return (
    <Card className={cn("border-0", a.is_abnormal ? "bg-warning/12" : "bg-secondary/50")}>
      <CardContent className="space-y-2.5 p-3.5">
        <div className="flex items-center gap-2">
          <AudioLines className={cn("size-4 shrink-0", a.is_abnormal ? "text-warning" : "text-success")} />
          <p className="text-[13px] font-semibold">Son moteur : {fr(a.label)}</p>
          <Badge variant={a.confidence >= 0.75 ? "success" : a.confidence >= 0.4 ? "warning" : "secondary"} className="ml-auto">
            {(a.confidence * 100).toFixed(0)}%
          </Badge>
        </div>
        <div className="space-y-1.5" aria-label="Probabilités par classe">
          {a.top3.map(([label, conf], i) => (
            <div key={label} className="flex items-center gap-2">
              <span className={cn("w-36 truncate text-[11px] sm:w-44", i === 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
                {fr(label)}
              </span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
                <span
                  className={cn("block h-full rounded-full", i === 0 ? (a.is_abnormal ? "bg-warning" : "bg-success") : "bg-foreground/25")}
                  style={{ width: `${Math.max(3, conf * 100)}%` }}
                />
              </span>
              <span className="w-9 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{(conf * 100).toFixed(0)}%</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Système concerné : <span className="font-medium text-foreground/80">{SYSTEM_FR[a.system] ?? a.system}</span>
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
      </CardContent>
    </Card>
  );
}
