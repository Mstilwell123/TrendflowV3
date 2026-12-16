import { PLAN } from "./docs.js";

export interface CreditEstimate {
  /** Source length in minutes, not rounded. */
  sourceMinutes: number;
  /** ceil(source minutes). This is the per-minute credit count before the API minimum. */
  minutesUsed: number;
  /** max(10, minutesUsed). API projects have a 10-credit minimum. */
  estimatedCredits: number;
}

/**
 * 1 credit = 1 minute of source video, rounded up.
 * API projects bill at least 10 credits. A 30 second video is 10 credits, not 1.
 * Whether those 10 credits also consume 10 minutes of the 900-credit monthly cap
 * is an assumption: the limitations page states the cap as "15 hours / 900 credits"
 * and does not say the minimum is exempt. This ledger counts estimated credits
 * toward the cap. A live run has to confirm the real charge.
 */
export function estimateCredits(durationS: number): CreditEstimate {
  const sourceMinutes = durationS / 60;
  const minutesUsed = Math.ceil(sourceMinutes - 1e-9);
  const estimatedCredits = Math.max(PLAN.apiProjectMinCredits, minutesUsed);
  return { sourceMinutes, minutesUsed, estimatedCredits };
}

export const MONTHLY_CAP_CREDITS = PLAN.monthlyCreditsProBetaAndMax;
