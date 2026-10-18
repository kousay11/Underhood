// OBDex DTC card — full record: title, description, causes (+likelihood), symptoms,
// repair estimate (difficulty / hours / cost / DIY). Data: report.mechanic.dtc (the
// writer embeds the retrieval service's OBDex records — US8, US37).
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { fixMojibake } from "@/lib/mojibake";
import type { DtcRecord } from "@/lib/report";

export function DtcCard({ rec }: { rec: DtcRecord }) {
  if (!rec.found) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
          <Badge variant="outline" className="font-mono">{rec.code}</Badge>
          code inconnu (hors génériques SAE J2011)
          {rec.family && <Badge variant="secondary" className="font-mono">{rec.family}</Badge>}
        </CardContent>
      </Card>
    );
  }
  const rep = rec.repair;
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 p-3 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">{rec.code}</Badge>
          {rec.category && <span className="text-xs text-muted-foreground">{fixMojibake(rec.category)}</span>}
        </div>
      </CardHeader>
      <CardContent className="space-y-2 p-3 pt-1">
        {rec.title && <p className="text-sm font-semibold">{fixMojibake(rec.title)}</p>}
        {rec.description && <p className="text-[13px] leading-relaxed text-muted-foreground">{fixMojibake(rec.description)}</p>}

        {rec.common_causes && rec.common_causes.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Causes fréquentes</p>
            <ul className="space-y-1">
              {rec.common_causes.slice(0, 3).map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-2 text-[13px]">
                  <span>{fixMojibake(c.cause)}</span>
                  {c.likelihood && <Badge variant="secondary">{fixMojibake(String(c.likelihood))}</Badge>}
                </li>
              ))}
            </ul>
          </div>
        )}

        {rec.symptoms && rec.symptoms.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Symptômes</p>
            <ul className="list-inside list-disc space-y-0.5 text-[12px] text-muted-foreground">
              {rec.symptoms.slice(0, 4).map((s, i) => (
                <li key={i}>{fixMojibake(s)}</li>
              ))}
            </ul>
          </div>
        )}

        {rep && (rep.difficulty || rep.estimated_hours || rep.estimated_cost_eur) && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {rep.difficulty && <Badge variant="secondary">{fixMojibake(String(rep.difficulty))}</Badge>}
            {rep.estimated_hours && (
              <Badge variant="secondary">temps: {rep.estimated_hours[0]}–{rep.estimated_hours[1]} h</Badge>
            )}
            {rep.estimated_cost_eur && (
              <Badge variant="secondary">coût: {rep.estimated_cost_eur[0]}–{rep.estimated_cost_eur[1]} €</Badge>
            )}
            {rep.diy_possible && <Badge variant="secondary">DIY possible</Badge>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
