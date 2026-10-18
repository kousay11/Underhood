// The 10 tap-the-lights of wizard step 3 (no photo needed). Codes are the YOLO short codes
// (backend/car_diag/knowledge.py::YOLO_SHORT) so tapped lights dedupe against photo
// detections by code. Colors = the symbol's usual colour (LIGHT_INFO).

export interface TapLight {
  code: string; // YOLO short code
  name: string; // grid label
  colour: "red" | "amber";
  system: string;
}

export const TAP_LIGHTS: TapLight[] = [
  { code: "Oil", name: "Oil pressure", colour: "red", system: "lubrication" },
  { code: "Overheat", name: "Overheating", colour: "red", system: "cooling" },
  { code: "Charge", name: "Charging", colour: "red", system: "electrical" },
  { code: "Brake", name: "Brakes", colour: "red", system: "brakes" },
  { code: "Master", name: "Master warning", colour: "red", system: "general" },
  { code: "Airbag", name: "Airbag", colour: "red", system: "safety" },
  { code: "CheckEng", name: "Check engine", colour: "amber", system: "engine" },
  { code: "ABS", name: "ABS", colour: "amber", system: "brakes" },
  { code: "ESP", name: "ESP", colour: "amber", system: "chassis" },
  { code: "Tire", name: "Tyres", colour: "amber", system: "tyres" },
];

export function lightLabel(code: string): string {
  const l = TAP_LIGHTS.find((t) => t.code === code);
  return l ? `${l.name} (${l.colour})` : code;
}
