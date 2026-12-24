export const names: Record<string, string>;
export const symbols: string[];
export type Snapshot = {
  action: string;
  symbol?: string;
  key?: string;
  reason?: string;
  entry?: number;
  sl?: number;
  tp?: number;
};
export function prepare(
  bars: Record<string, unknown[]>,
  calendar: { date: string; close: string }[],
  from: string,
  asOf: number,
): Array<{ date: string; rows: { quotes: { t: number }[] }[] }>;
export function replay(
  day: ReturnType<typeof prepare>[number],
  scope: string,
  mode: string,
  cost: number,
  weights: null,
  delay: number,
  snapshot: Snapshot,
): {
  net: number;
  key: string;
  symbol: string;
  entry: number;
  exit: number;
  why: string;
}[];
