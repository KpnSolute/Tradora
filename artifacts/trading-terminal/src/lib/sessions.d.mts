import type { prepare, Snapshot } from "./portfolio.mjs";
export const plans: Record<string, object>;
export function sim(
  day: ReturnType<typeof prepare>[number],
  eligible: number[],
  plan: object,
  cost: number,
  delay: number,
  state: Snapshot,
): { net: number }[];
