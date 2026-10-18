import { describe, expect, it } from "vitest";
import {
  buildResumeForm,
  buildRunForm,
  composedSymptoms,
  measurementsJson,
  vehicleText,
  type DiagInput,
} from "./diag";

const lightLabel = (code: string) => ({ CheckEng: "Check engine (amber)", Charge: "Battery / charging (red)" }[code] ?? code);

const base: DiagInput = {
  make: "Peugeot", model: "208", year: "2018", mileage: "85000",
  symptoms: "Rough idle when cold and a ticking noise.",
  flashing: false, dtcCodes: ["p0301"], measureOff: "12.1", measureRun: "",
  lightCodes: ["CheckEng", "Charge"], audioContext: "idle",
};

describe("vehicleText", () => {
  it("joins make, model, year and mileage", () => {
    expect(vehicleText(base)).toBe("Peugeot 208 2018, 85000 km");
  });
  it("omits the missing parts", () => {
    expect(vehicleText({ ...base, model: "", year: "", mileage: "" })).toBe("Peugeot");
    expect(vehicleText({ ...base, make: "", model: "", year: "", mileage: "" })).toBe("");
  });
});

describe("composedSymptoms", () => {
  it("returns the raw text untouched when nothing extra was picked", () => {
    expect(composedSymptoms({ ...base, lightCodes: [], flashing: false }, lightLabel)).toBe(base.symptoms);
  });
  it("appends the tapped lights and the flashing note", () => {
    const out = composedSymptoms({ ...base, flashing: true }, lightLabel);
    expect(out).toBe(
      `${base.symptoms}\nWarning lights on: Check engine (amber), Battery / charging (red).\nThe engine light is flashing.`,
    );
  });
});

describe("measurementsJson", () => {
  it("serialises the entered voltages with a V unit", () => {
    expect(measurementsJson(base)).toBe('{"engine_off_v":"12.1 V"}');
    expect(measurementsJson({ ...base, measureRun: "13.1" })).toBe(
      '{"engine_off_v":"12.1 V","running_v":"13.1 V"}',
    );
  });
  it("is undefined when nothing was measured", () => {
    expect(measurementsJson({ ...base, measureOff: "", measureRun: "  " })).toBeUndefined();
  });
});

describe("buildRunForm", () => {
  it("fills every multipart field of POST /diag/run", () => {
    const photo = new File([new Uint8Array(4)], "dash.png", { type: "image/png" });
    const fd = buildRunForm({
      ...base,
      photo,
      audio: new Blob([new Uint8Array(2)], { type: "audio/wav" }),
      audioName: "clip.wav",
    }, { lightLabel, language: "fr" });
    expect(fd.get("vehicle_text")).toBe("Peugeot 208 2018, 85000 km");
    expect(fd.getAll("dtc_codes")).toEqual(["P0301"]);
    expect(fd.get("measurements")).toBe('{"engine_off_v":"12.1 V"}');
    expect(fd.get("audio_context")).toBe("idle");
    expect(fd.get("language")).toBe("fr");
    const img = fd.get("image") as File;
    expect(img.name).toBe("dash.png");
    expect((fd.get("audio") as File).name).toBe("clip.wav");
  });

  it("keeps the symptoms text as the free-text field and upper-cases DTCs", () => {
    const fd = buildRunForm(base, { lightLabel, language: "en" });
    expect(String(fd.get("text"))).toContain("Warning lights on: Check engine (amber), Battery / charging (red).");
    expect(fd.get("text")).not.toBeNull();
  });

  it("omits optional fields that are absent", () => {
    const fd = buildRunForm({ ...base, make: "", model: "", year: "", mileage: "", dtcCodes: [], lightCodes: [], symptoms: "it rattles", measureOff: "", measureRun: "", audioContext: "" }, { lightLabel, language: "fr" });
    expect(fd.get("vehicle_text")).toBe("");
    expect(fd.getAll("dtc_codes")).toEqual([]);
    expect(fd.get("measurements")).toBeNull();
    expect(fd.get("audio_context")).toBeNull();
    expect(fd.get("image")).toBeNull();
    expect(fd.get("audio")).toBeNull();
  });

  it("carries the per-conversation model overrides when set", () => {
    const fd = buildRunForm(base, { lightLabel, language: "fr", llmModel: "minicpm-v-4.7-1b" });
    expect(fd.get("llm_model")).toBe("minicpm-v-4.7-1b");
    expect(fd.get("vlm_model")).toBeNull();
  });

  it("renames an extension-less camera capture so the backend accepts it", () => {
    const raw = new File([new Uint8Array(1)], "IMG_1234", { type: "image/jpeg" });
    const fd = buildRunForm({ ...base, photo: raw, audio: null, audioName: "" }, { lightLabel, language: "fr" });
    expect((fd.get("image") as File).name).toBe("dashboard.jpg");
    const rawAudio = new File([new Uint8Array(1)], "REC-1", { type: "audio/webm" });
    const fd2 = buildRunForm({ ...base, photo: null, audio: rawAudio, audioName: "REC-1" }, { lightLabel, language: "fr" });
    // the backend allow-list (AUDIO_EXT) has no .webm and librosa cannot decode it: the wizard
    // re-encodes recordings to WAV before upload, so an un-converted capture is renamed to .wav
    expect((fd2.get("audio") as File).name).toBe("clip.wav");
  });
});

describe("buildResumeForm", () => {
  it("sends the run id plus only the answered fields", () => {
    const fd = buildResumeForm("abc123", { symptoms: "it is the fuel pump", dtcCodes: ["p0135"] });
    expect(fd.get("run_id")).toBe("abc123");
    expect(fd.get("symptoms")).toBe("it is the fuel pump");
    expect(fd.getAll("dtc_codes")).toEqual(["P0135"]);
    expect(fd.get("vehicle_text")).toBeNull();
    expect(fd.get("image")).toBeNull();
  });
});
