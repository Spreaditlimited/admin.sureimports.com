/** Public procurement fees; agreed partner rates and buyer remuneration are separate. */
export const DEFAULT_PURCHASING_FEE = 10;
export const LEGACY_PURCHASING_FEE = 15;
export const TRAINING_REWARD_FEE = 7.5;
export const TRAINING_REWARD_DISCOUNT = 25;

function percent(value: unknown, fallback: number): number {
  if (value == null || String(value).trim() === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 100 ? number : fallback;
}

export function purchasingFeePercent({ editable, configured, snapshot, invitationReward = false }: {
  editable: boolean; configured: unknown; snapshot?: unknown; invitationReward?: boolean;
}): number {
  // Paid/approved orders retain their recorded fee. Missing legacy snapshots must
  // not silently acquire today's fee when an old order is reconciled.
  if (!editable) return percent(snapshot, LEGACY_PURCHASING_FEE);
  const standard = percent(configured, DEFAULT_PURCHASING_FEE);
  return invitationReward ? Math.min(standard, TRAINING_REWARD_FEE) : standard;
}
