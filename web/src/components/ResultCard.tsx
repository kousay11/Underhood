// Evidence card — one retrieved manual passage with its page-level citation
// (manual, page, section). Data: report.mechanic.evidence (US7). Reuses the old
// search-hit card structure; the citation line now comes from the report's Evidence.
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { fixMojibake } from "@/lib/mojibake";
import type { EvidenceItem } from "@/lib/report";

export function EvidenceCard({ ev }: { ev: EvidenceItem }) {
  const [open, setOpen] = useState(false);
  const c = ev.citation as { make?: string; model?: string; page?: number; source_url?: string; year_min?: number; year_max?: number };
  const period = c?.year_min && c?.year_max ? `${c.year_min}${c.year_max !== c.year_min ? `–${c.year_max}` : ""}` : c?.year_min;
  return (
    <Card>
      <CardContent className="space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline" className="font-mono">{ev.id}</Badge>
          {typeof ev.score === "number" && (
            <span className="text-[11px] tabular-nums text-muted-foreground">{(ev.score * 100).toFixed(0)}%</span>
          )}
        </div>
        {ev.header && <p className="text-xs font-semibold text-foreground/90">{fixMojibake(ev.header)}</p>}
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {open ? fixMojibake(ev.text) : <span className="line-clamp-3">{fixMojibake(ev.text)}</span>}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
          <span className="font-medium text-foreground/70">{fixMojibake(ev.source)}</span>
          {c?.page ? <span>· p.{c.page}</span> : null}
          {c?.source_url && (
            <a href={c.source_url} target="_blank" rel="noreferrer" className="text-primary/80 underline-offset-2 hover:underline">
              source
            </a>
          )}
          {c?.make && period ? <span className="sr-only">{`${c.make} ${c.model ?? ""} (${period})`}</span> : null}
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="text-[11px] font-medium text-primary/80 underline-offset-2 transition-colors hover:text-primary hover:underline"
        >
          {open ? "réduire" : "tout lire"}
        </button>
      </CardContent>
    </Card>
  );
}
