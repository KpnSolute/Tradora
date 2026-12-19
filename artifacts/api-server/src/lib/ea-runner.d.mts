import type { paperLab } from "./ea-paper";
export type State = {
  start: number;
  end: number;
  entries: number;
  qty: number;
  basis: number;
  realized: number;
  bar: number;
  bars: number;
  ticks: number;
  errors: number;
  stopping: boolean;
  done: boolean;
  pending: null | { token: string; side: string; reason: string; at: number };
  reason: string;
};
export function runner(
  lab: ReturnType<typeof paperLab>,
  log: (row: { name: string; time: number; state: State }) => void,
  now?: () => number,
): { tick: () => Promise<void>; stop: () => void; state: State };
