// The last submitted form, kept in memory so a "needs info" answer can be re-sent with the same photo and
// recording, and so the live progress screen can show the local photo / waveform while the agents work.
import type { DiagnoseRequest } from './types';

export interface Draft {
  request: DiagnoseRequest;
  photoUri: string | null;
  audioUri: string | null;
  levels?: number[];
}

let current: Draft | null = null;

export function setDraft(d: Draft) {
  current = d;
}

export function getDraft(): Draft | null {
  return current;
}
