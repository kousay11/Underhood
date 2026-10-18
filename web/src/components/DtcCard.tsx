import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { DtcRecord } from "@/lib/api";

export function DtcCard({ rec }: { rec: DtcRecord }) {
  if (!rec.found) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
          <Badge variant="outline" className="font-mono">{rec.code}</Badge>
          code inconnu (hors génériques SAE J2012)
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 p-3 pb-2">
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono">{rec.code}</Badge>
          {rec.category && <span className="text-xs text-muted-foreground">{rec.category}</span>}
        </div>
      </CardHeader>
      <CardContent className="space-y-2 p-3 pt-1">
        <p className="text-sm font-semibold">{rec.title}</p>
        {rec.description && <p className="text-[13px] leading-relaxed text-muted-foreground">{rec.description}</p>}

        {rec.common_causes && rec.common_causes.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Causes fréquentes</p>
            <ul className="space-y-1">
              {rec.common_causes.slice(0, 3).map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-2 text-[13px]">
                  <span>{c.cause}</span>
                  {c.likelihood && <Badge variant="secondary">{c.likelihood}</Badge>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {rec.repair && (rec.repair.difficulty || rec.repair.cost || rec.repair.hours) && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {rec.repair.difficulty && <Badge variant="secondary">difficulté: {rec.repair.difficulty}</Badge>}
            {rec.repair.cost && <Badge variant="secondary">coût: {rec.repair.cost}</Badge>}
            {rec.repair.hours && <Badge variant="secondary">temps: {rec.repair.hours}</Badge>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
