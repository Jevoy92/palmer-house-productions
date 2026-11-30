/** Production scope is a draft until the team confirms a term, schedule and quote. */
export const PRODUCTION_CONTRACT_TERMS = [3, 6, 12] as const;
export type ProductionContractTerm = (typeof PRODUCTION_CONTRACT_TERMS)[number];
export const PRODUCTION_DEPOSIT_RATE = 0.5;
export const PRODUCTION_TERM_DISCOUNTS: Record<ProductionContractTerm, number> = {
  3: 0.1,
  6: 0.15,
  12: 0.2,
};
export function productionTermPrice(base: number, term?: ProductionContractTerm): number {
  return Math.round(base * (1 - (term ? PRODUCTION_TERM_DISCOUNTS[term] : 0)) * 100) / 100;
}
export function isProductionContractTerm(value: unknown): value is ProductionContractTerm {
  return typeof value === "number" && PRODUCTION_CONTRACT_TERMS.some((term) => term === value);
}
export const PRODUCTION_CONTRACT_NOTE =
  "Filming requires a 3-, 6-, or 12-month contract. Pay 50% of each month’s production upfront and the remaining 50% when that month’s final assets are approved. Scope, dates, tax and travel are confirmed before you commit.";

export const CUT_LENGTHS = [15, 30, 60] as const;
export type CutMix = Record<15 | 30 | 60, number>;
export function cutSeconds(cuts: CutMix): number {
  return CUT_LENGTHS.reduce((sum, duration) => sum + duration * cuts[duration], 0);
}
export function validCutMix(cuts: CutMix, minutes: number): boolean {
  return (
    CUT_LENGTHS.every(
      (duration) => Number.isInteger(cuts[duration]) && cuts[duration] >= 0 && cuts[duration] <= 80,
    ) && cutSeconds(cuts) <= minutes * 60
  );
}
export function cutMixLabel(cuts: CutMix, minutes: number): string {
  const parts = CUT_LENGTHS.filter((duration) => cuts[duration] > 0).map(
    (duration) => `${cuts[duration]} × ${duration}s`,
  );
  const left = minutes * 60 - cutSeconds(cuts);
  return (
    [...parts, ...(left > 0 ? [`${left}s of cuts to decide`] : [])].join(" · ") ||
    "Cut mix to confirm"
  );
}
