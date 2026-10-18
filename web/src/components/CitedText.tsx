import { Fragment } from "react";
import type { SearchHit } from "@/lib/api";
import { cn } from "@/lib/utils";

/**
 * Renders diagnosis text with [S#] citation tokens turned into interactive chips.
 * - hover (desktop): tooltip with the passage document + snippet
 * - tap/click: onJump(index) — the parent expands and scrolls to that source
 * Tokens pointing outside the retrieved set are rendered inert.
 */
const CITE = /\[S(\d{1,2})\]/g;

export function CitedText({
  text,
  hits,
  onJump,
}: {
  text: string;
  hits: SearchHit[];
  onJump?: (index: number) => void;
}) {
  const parts: (string | number)[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  CITE.lastIndex = 0;
  while ((m = CITE.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(Number(m[1]));
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));

  if (parts.length === 1 && typeof parts[0] === "string") return <>{text}</>;

  return (
    <>
      {parts.map((part, i) =>
        typeof part === "string" ? (
          <Fragment key={i}>{part}</Fragment>
        ) : part - 1 < hits.length ? (
          <CiteChip key={i} n={part} hit={hits[part - 1]} onJump={() => onJump?.(part - 1)} />
        ) : (
          <span key={i} className="text-muted-foreground/50">
            [S{part}]
          </span>
        ),
      )}
    </>
  );
}

function CiteChip({ n, hit, onJump }: { n: number; hit: SearchHit; onJump: () => void }) {
  const c = hit.citation;
  const doc = c
    ? `${c.make ?? ""} ${c.model ?? ""}${c.page != null ? ` · p.${c.page}` : ""}`.trim()
    : "Passage du manuel";
  const snippet = (hit.text ?? "").replace(/\s+/g, " ").slice(0, 180);

  return (
    <span className="group relative inline">
      <button
        type="button"
        onClick={onJump}
        aria-label={`Ouvrir la source S${n}`}
        className={cn(
          "mx-0.5 inline-flex -translate-y-[3px] items-center rounded-md bg-primary/12 px-1 py-px",
          "font-mono text-[10.5px] font-bold leading-tight text-primary",
          "transition-colors hover:bg-primary/25 focus-visible:outline-2 focus-visible:outline-primary",
        )}
      >
        S{n}
      </button>
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-40 mb-1.5 hidden w-[260px] -translate-x-1/2 rounded-lg border border-border bg-popover p-2.5 text-left group-hover:block"
      >
        <span className="mb-1 block text-[11px] font-semibold text-foreground">{doc}</span>
        <span className="line-clamp-3 block text-[11px] leading-snug text-muted-foreground">
          {snippet}…
        </span>
      </span>
    </span>
  );
}
