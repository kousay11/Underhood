import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { SearchHit } from "@/lib/api";
import { cn } from "@/lib/utils";

const LEVEL_LABEL: Record<string, { label: string; variant: "default" | "secondary" | "warning" }> = {
  "make+model+year": { label: "manuel exact", variant: "default" },
  "make+model": { label: "marque + modèle", variant: "secondary" },
  make: { label: "marque", variant: "warning" },
  none: { label: "élargi", variant: "warning" },
};

export function ResultCard({
  hit,
  index,
  expanded,
  active,
}: {
  hit: SearchHit;
  index: number;
  expanded: boolean;
  active?: boolean;
}) {
  const c = hit.citation;
  const lvl = hit.filter_level ? LEVEL_LABEL[hit.filter_level] ?? LEVEL_LABEL.none : null;
  const period =
    c && c.year_min && c.year_max ? `${c.year_min}${c.year_max !== c.year_min ? `–${c.year_max}` : ""}` : c?.year_min;

  return (
    <Card className={cn("gap-0", expanded && "border-primary/30 bg-accent/20", active && "cite-pulse border-primary/60")}>
      <CardContent className="space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline" className={cn("font-mono", active && "border-primary/60 text-primary")}>
            S{index + 1}
          </Badge>
          <div className="flex items-center gap-1.5">
            {lvl && (
              <Badge variant={lvl.variant}>{lvl.label}</Badge>
            )}
            {typeof hit.rerank_score === "number" && (
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {(hit.rerank_score * 100).toFixed(0)}%
              </span>
            )}
          </div>
        </div>

        {hit.header && <p className="text-xs font-semibold text-foreground/90">{hit.header}</p>}

        <p className="text-[13px] leading-relaxed text-muted-foreground">
          {expanded ? hit.text : <span className="line-clamp-3">{hit.text}</span>}
        </p>

        {c && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
            <span className="font-medium text-foreground/70">
              {c.make} {c.model}
              {period ? ` (${period})` : ""}
            </span>
            {c.page ? <span>· p.{c.page}</span> : null}
            {c.source_url && (
              <a
                href={c.source_url}
                target="_blank"
                rel="noreferrer"
                className="truncate text-primary/80 underline-offset-2 hover:underline"
              >
                source
              </a>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
