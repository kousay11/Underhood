import { describe, expect, it } from "vitest";
import { fixMojibake } from "./mojibake";

describe("fixMojibake (corpus double-encoding display fix — stays client-side per PRD B)", () => {
  it("repairs double-encoded French accents", () => {
    expect(fixMojibake("le systÃ¨me de charge")).toBe("le système de charge");
    expect(fixMojibake("lâ€™avertisseur de pression")).toBe("l\u2019avertisseur de pression"); // 0x92 -> U+2019
  });

  it("leaves clean text untouched", () => {
    expect(fixMojibake("le système de charge est hors service")).toBe("le système de charge est hors service");
    expect(fixMojibake("no mojibake here 123")).toBe("no mojibake here 123");
  });

  it("keeps unrepresentable characters verbatim", () => {
    expect(fixMojibake("emoji 🚗 stays")).toBe("emoji 🚗 stays");
  });

  it("fixes segments independently across newlines", () => {
    expect(fixMojibake("ligne un: l’huile\nligne deux: propre")).toBe("ligne un: l’huile\nligne deux: propre");
  });
});
