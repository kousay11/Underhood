import type { AudioContext, VehicleInput } from '../../lib/types';

export type WizardState = {
  vehicle: VehicleInput;
  text: string;
  codes: string[];
  flashing: boolean;
  photo: string | null;
  audio: string | null;
  levels: number[];          // microphone levels captured while recording (0..1), drawn as the waveform
  context: AudioContext;
  lights: string[];          // warning lights ticked in the light grid (no photo needed)
  battery: { off: string; on: string };   // workshop profile: battery voltage measured, engine off / running
};

export type StepProps = { s: WizardState; set: (patch: Partial<WizardState>) => void };
