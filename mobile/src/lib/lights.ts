// Warning lights the vision model knows (YOLO best_R4, 10 classes) and the engine sounds the audio model knows
// (AST, 9 classes), with their icons (MaterialCommunityIcons) and labels.
import type { ComponentProps } from 'react';
import type { MaterialCommunityIcons } from '@expo/vector-icons';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export const LIGHTS: { id: string; icon: IconName; fr: string; en: string; colour: string }[] = [
  { id: 'oil_pressure', icon: 'oil', fr: "Pression d'huile", en: 'Oil pressure', colour: 'red' },
  { id: 'coolant_temperature', icon: 'coolant-temperature', fr: 'Température', en: 'Overheating', colour: 'red' },
  { id: 'charging_battery', icon: 'car-battery', fr: 'Charge batterie', en: 'Charging', colour: 'red' },
  { id: 'brake_system', icon: 'car-brake-alert', fr: 'Freinage', en: 'Brakes', colour: 'red' },
  { id: 'master_warning', icon: 'alert', fr: 'Alerte générale', en: 'Master warning', colour: 'red' },
  { id: 'airbag', icon: 'airbag', fr: 'Airbag', en: 'Airbag', colour: 'red' },
  { id: 'engine_check', icon: 'engine', fr: 'Moteur', en: 'Check engine', colour: 'amber' },
  { id: 'abs', icon: 'car-brake-abs', fr: 'ABS', en: 'ABS', colour: 'amber' },
  { id: 'stability_control', icon: 'car-esp', fr: 'ESP', en: 'ESP', colour: 'amber' },
  { id: 'tyre_pressure', icon: 'car-tire-alert', fr: 'Pneus', en: 'Tyres', colour: 'amber' },
];

const BY_ID = Object.fromEntries(LIGHTS.map((l) => [l.id, l]));

export function lightIcon(id: string): IconName {
  return BY_ID[id]?.icon ?? 'alert-circle-outline';
}

export function lightLabel(id: string, lang: 'fr' | 'en') {
  return BY_ID[id]?.[lang] ?? id;
}

export const SOUNDS: { id: string; icon: IconName; fr: string; en: string; normal: boolean }[] = [
  { id: 'normal_engine_idle', icon: 'engine-outline', fr: 'Ralenti normal', en: 'Normal idle', normal: true },
  { id: 'normal_engine_startup', icon: 'key-variant', fr: 'Démarrage normal', en: 'Normal start-up', normal: true },
  { id: 'normal_brakes', icon: 'car-brake-hold', fr: 'Freinage normal', en: 'Normal braking', normal: true },
  { id: 'low_oil', icon: 'oil-level', fr: "Manque d'huile", en: 'Low oil', normal: false },
  { id: 'bad_ignition', icon: 'flash-alert', fr: 'Allumage défaillant', en: 'Bad ignition', normal: false },
  { id: 'dead_battery', icon: 'battery-alert-variant-outline', fr: 'Batterie faible', en: 'Weak battery', normal: false },
  { id: 'serpentine_belt', icon: 'sync-alert', fr: 'Courroie', en: 'Serpentine belt', normal: false },
  { id: 'power_steering', icon: 'steering', fr: 'Direction assistée', en: 'Power steering', normal: false },
  { id: 'worn_out_brakes', icon: 'car-brake-worn-linings', fr: 'Plaquettes usées', en: 'Worn brakes', normal: false },
];

const SOUND_BY_ID = Object.fromEntries(SOUNDS.map((s) => [s.id, s]));

export function soundLabel(id: string | undefined, lang: 'fr' | 'en') {
  return (id && SOUND_BY_ID[id]?.[lang]) ?? id ?? '—';
}

export function soundIcon(id: string | undefined): IconName {
  return (id && SOUND_BY_ID[id]?.icon) || 'waveform';
}
