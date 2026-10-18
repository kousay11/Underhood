// Client-side display fix for the corpus's double-encoded UTF-8 (Windows-1252).
// Stays in the client on purpose (PRD B: "the client-side mojibake display fix stays in
// the client — a rendering concern; the server-side move is a follow-up").

/**
 * Best-effort repair of double-encoded UTF-8 ("systÃ¨me" -> "système", "lâ€™avertisseur" ->
 * "l'avertisseur") present in parts of the indexed corpus. The corpus was double-encoded via
 * Windows-1252, so the reverse map covers its 0x80-0x9F specials. Segments are decoded
 * independently (fatal UTF-8): clean French text fails the decode and is returned unchanged,
 * and characters not representable in Windows-1252 act as segment boundaries.
 */
const W1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x201c: 0x93, 0x201d: 0x94,
  0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99,
  0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x0178: 0x9e,
};

export function fixMojibake(s: string): string {
  if (!/Ã|Â|Å|â/.test(s)) return s;
  const dec = new TextDecoder("utf-8", { fatal: true });
  const out: string[] = [];
  let seg = "";
  const flush = () => {
    if (!seg) return;
    // Re-encode: chars < 0x100 are the original bytes, W1252 specials map back to 0x80-0x9F.
    // A continuation byte (0x80-0xBF) completes an open sequence, or is re-encoded as its own
    // C2 xx UTF-8 pair when standalone (the corpus contains raw NBSPs in 0x80-0xBF).
    const bytes: number[] = [];
    let need = 0;
    for (let i = 0; i < seg.length; i++) {
      const c = seg.charCodeAt(i);
      const b = c < 0x100 ? c : W1252[c];
      if (b === undefined) return out.push(seg), (seg = ""), void 0; // unrepresentable: keep verbatim
      if (b < 0x80) {
        bytes.push(b);
        need = 0;
      } else if (b >= 0xc2 && b <= 0xdf) {
        bytes.push(b);
        need = 1;
      } else if (b >= 0xe0 && b <= 0xef) {
        bytes.push(b);
        need = 2;
      } else if (b >= 0xf0 && b <= 0xf4) {
        bytes.push(b);
        need = 3;
      } else if (need > 0) {
        bytes.push(b);
        need--;
      } else {
        bytes.push(0xc2, b);
      }
    }
    try {
      out.push(dec.decode(new Uint8Array(bytes)));
      seg = "";
    } catch {
      // dangling lead byte (e.g. a clean accented char): keep the segment verbatim
      out.push(seg);
      seg = "";
    }
  };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "\n") {
      flush();
      out.push(ch);
    } else {
      const c = ch.charCodeAt(0);
      if (c > 0xff && W1252[c] === undefined) {
        flush();
        out.push(ch);
      } else {
        seg += ch;
      }
    }
  }
  flush();
  return out.join("");
}
