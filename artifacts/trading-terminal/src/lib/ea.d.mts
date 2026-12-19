export type Bar = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
};
type Strategy = {
  id: string;
  name: string;
  tag: string;
  markets: string[];
  minBars: number;
  params: Record<string, number>;
  entry: (
    index: number,
    indicators: unknown,
    params: Record<string, number>,
    state: object,
    context: { cls: string },
  ) => { side: string; score: number; reason: string } | null;
};
export const BOTS: Record<string, Strategy>;
export function barsFixture(days?: number): Bar[];
export function buildIndicators(
  bars: Bar[],
  tf: string,
  options: object,
): unknown;
export function backtest(
  bars: Bar[],
  tf: string,
  bot: Strategy,
  params: object,
  risk: object,
  opt: object,
): {
  stats: {
    n: number;
    total: number;
    win: number;
    maxDD: number;
    exp: number;
    pf: number;
    curve: number[];
  };
  trades: {
    entryT: number;
    side: string;
    entry: number;
    exit: number;
    why: string;
    pnl: number;
  }[];
};
