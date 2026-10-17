import { AlertTriangle, OctagonAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { LightRule } from "@/lib/api";
import { cn } from "@/lib/utils";

export interface Urgency {
  urgency: "stop" | "soon" | "info";
  message: string;
  label: string;
  colour?: string;
}

export function UrgencyBanner({ u }: { u: Urgency }) {
  const stop = u.urgency === "stop";
  return (
    <Card
      className={cn(
        "border-0",
        stop ? "bg-destructive/15" : u.urgency === "soon" ? "bg-warning/15" : "bg-muted/60",
      )}
    >
      <CardContent className="flex items-start gap-3 p-3">
        {stop ? (
          <OctagonAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
        ) : (
          <AlertTriangle className={cn("mt-0.5 size-5 shrink-0", u.urgency === "soon" ? "text-warning" : "text-muted-foreground")} />
        )}
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={stop ? "destructive" : u.urgency === "soon" ? "warning" : "secondary"}>{u.label}</Badge>
            {u.colour && <span className="text-[11px] text-muted-foreground">{u.colour}</span>}
          </div>
          <p className="text-[13px] leading-relaxed text-foreground/90">{u.message}</p>
        </div>
      </CardContent>
    </Card>
  );
}

export function pickUrgency(lights: LightRule[]): Urgency | null {
  // stop > soon > info, first non-empty rule wins
  const rank = { stop: 0, soon: 1, info: 2 };
  let best: Urgency | null = null;
  for (const l of lights) {
    for (const rule of [l.light, l.colour_rule]) {
      if (!rule?.urgency || !rule.message_fr) continue;
      const u: Urgency = {
        urgency: rule.urgency,
        message: rule.message_fr,
        label: rule.urgency === "stop" ? "Arrêt immédiat" : rule.urgency === "soon" ? "À vérifier rapidement" : "Info",
        colour: rule.urgency && "colour" in rule ? (rule as { colour?: string }).colour : undefined,
      };
      if (!best || rank[u.urgency] < rank[best.urgency]) best = u;
    }
  }
  return best;
}
