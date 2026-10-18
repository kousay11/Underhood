// The six graph nodes (backend/garage_agent/graph.py), their icon and accent colour, and how to read each node's
// state from a job (done steps + partial results).
import { colors } from '../theme';
import type { IconName } from './lights';
import type { Job } from './types';

export const NODES = ['intake', 'vision', 'audio', 'diagnostic', 'critic', 'writer'] as const;
export type NodeId = (typeof NODES)[number];
export type NodeState = 'pending' | 'active' | 'done' | 'skipped' | 'error';

export const AGENT: Record<NodeId, { icon: IconName; color: string; deps: NodeId[] }> = {
  intake: { icon: 'clipboard-text-search-outline', color: colors.blue, deps: [] },
  vision: { icon: 'eye-outline', color: colors.amber, deps: ['intake'] },
  audio: { icon: 'waveform', color: colors.green, deps: ['intake'] },
  diagnostic: { icon: 'book-open-page-variant-outline', color: colors.cyan, deps: ['vision', 'audio'] },
  critic: { icon: 'shield-check-outline', color: colors.violet, deps: ['diagnostic'] },
  writer: { icon: 'file-document-edit-outline', color: '#FF6FD8', deps: ['critic'] },
};

export function nodeStates(job: Job | null): Record<NodeId, NodeState> {
  const done = new Set(job?.steps ?? []);
  const p = job?.partial ?? {};
  const running = !job || job.status === 'queued' || job.status === 'running';
  const out = {} as Record<NodeId, NodeState>;
  for (const n of NODES) {
    if (done.has(n)) {
      const st = n === 'vision' ? p.vision?.status : n === 'audio' ? p.audio?.status : undefined;
      out[n] = st === 'not_provided' ? 'skipped' : st === 'error' ? 'error' : 'done';
    } else if (AGENT[n].deps.every((d) => done.has(d))) {
      out[n] = running ? 'active' : job?.status === 'error' ? 'error' : 'pending';
    } else {
      out[n] = 'pending';
    }
  }
  return out;
}
