import { describe, expect, it } from "vitest";
import { confTier, pdfUrl, reportStats, urgencyMeta } from "./report";

describe("confTier", () => {
  it("maps the critic's support/confidence score to HIGH / MEDIUM / LOW", () => {
    expect(confTier(0.97)).toBe("high");
    expect(confTier(0.75)).toBe("high");
    expect(confTier(0.5)).toBe("medium");
    expect(confTier(0.3)).toBe("low");
  });
});

describe("urgencyMeta", () => {
  it("maps the critic's urgency to its banner tone (no client heuristic: input is the critic's decision)", () => {
    expect(urgencyMeta("stop").tone).toBe("stop");
    expect(urgencyMeta("soon").tone).toBe("soon");
    expect(urgencyMeta("monitor").tone).toBe("monitor");
  });
});

describe("pdfUrl", () => {
  it("points at the backend download endpoint", () => {
    expect(pdfUrl("2aaf5a98f0e3")).toBe("/diag/reports/2aaf5a98f0e3.pdf");
  });
});

describe("reportStats", () => {
  const report = {
    mechanic: {
      perception: { lights: [{ code: "ABS" }, { code: "Tire" }, { code: "Charge" }], audio: null },
      evidence: [{ id: "S1" }, { id: "S2" }],
    },
  };
  it("counts detected lights plus tapped-but-undetected ones, and the evidence cards", () => {
    const s = reportStats(report as never, ["CheckEng"]);
    expect(s.lights).toBe(4);
    expect(s.sources).toBe(2);
  });
  it("does not double-count a tapped light that was also detected", () => {
    expect(reportStats(report as never, ["ABS"]).lights).toBe(3);
  });
});
