// lib/budget.ts
// Single source of truth for money math. Sums run in cents so decimals never drift.
import { getEstimatedPrice, hasPrice, type PriceEstimate } from "@/lib/ingredient-prices";

export const MAX_PRICE = 1_000_000; // same limit as /api/shopping
export const MAX_QTY = 100_000; // same limit as /api/shopping
export const MAX_LIST_BUDGET = 10_000_000; // same limit as /api/shopping-lists

export interface MoneyItem {
  ingredient_name: string;
  quantity: number | null;
  unit: string | null;
  actual_price: number | null;
  checked: boolean;
}

const toCents = (kes: number) => Math.round(kes * 100);
export const fromCents = (cents: number) => cents / 100;

export const formatKes = (kes: number) =>
  `KES ${kes.toLocaleString("en-KE", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/** "" → 0. Not a number, negative or above max → null. Rounded to cents. */
export function parseKes(raw: string, max: number): number | null {
  const text = raw.trim();
  if (text === "") return 0;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return fromCents(toCents(n));
}

/** actual_price is the price PER UNIT. Line cost = price × quantity (quantity defaults to 1). */
export function lineCents(item: MoneyItem): number | null {
  if (item.actual_price === null) return null;
  return toCents(item.actual_price * (item.quantity ?? 1));
}

/**
 * Market estimate for an unpriced item. Only given when the item's unit matches the
 * market unit (or has no unit). "500 g" of something priced per kg gets no estimate,
 * rather than a wrong one.
 */
export function estimateLine(item: MoneyItem): { est: PriceEstimate; cents: number } | null {
  if (item.actual_price !== null || !hasPrice(item.ingredient_name)) return null;
  const est = getEstimatedPrice(item.ingredient_name);
  if (item.unit && item.unit.trim().toLowerCase() !== est.unit) return null;
  return { est, cents: toCents(est.typical * (item.quantity ?? 1)) };
}

export interface ListTotals {
  spent: number; // bought items with a price
  toBuy: number; // not bought yet, with a price
  planned: number; // spent + toBuy
  estimate: number; // ≈ market estimate for unpriced items not bought yet
  estimatedCount: number;
  unpricedToBuy: number;
  unpricedBought: number; // bought but no price → spent is understated
  budget: number;
  remaining: number; // budget − planned (negative = over)
  overBudget: boolean;
}

export function listTotals(items: MoneyItem[], budget: number): ListTotals {
  let spent = 0;
  let toBuy = 0;
  let estimate = 0;
  let estimatedCount = 0;
  let unpricedToBuy = 0;
  let unpricedBought = 0;

  for (const item of items) {
    const cents = lineCents(item);
    if (cents !== null) {
      if (item.checked) spent += cents;
      else toBuy += cents;
      continue;
    }
    if (item.checked) {
      unpricedBought += 1;
      continue;
    }
    unpricedToBuy += 1;
    const line = estimateLine(item);
    if (line) {
      estimate += line.cents;
      estimatedCount += 1;
    }
  }

  const budgetCents = toCents(Math.max(0, budget));
  const planned = spent + toBuy;
  return {
    spent: fromCents(spent),
    toBuy: fromCents(toBuy),
    planned: fromCents(planned),
    estimate: fromCents(estimate),
    estimatedCount,
    unpricedToBuy,
    unpricedBought,
    budget: fromCents(budgetCents),
    remaining: fromCents(budgetCents - planned),
    overBudget: budgetCents > 0 && planned > budgetCents,
  };
}

/** Recipe costs are for recipe.servings. Scale them to the servings actually planned. */
export function scaledCost(
  cost: { min: number; max: number },
  recipeServings: number,
  plannedServings: number,
): { min: number; max: number } {
  const factor = Math.max(1, plannedServings) / Math.max(1, recipeServings);
  return { min: Math.round(cost.min * factor), max: Math.round(cost.max * factor) };
}

// ---------- Budget report (shared by /api/budget, the assistant and the Budget tab) ----------
export type BudgetPeriod = "week" | "month" | "year";
export const BUDGET_PERIODS: BudgetPeriod[] = ["week", "month", "year"];

export interface BudgetBucket { key: string; label: string; days: number; spent: number; planned: number }
export interface BudgetHistoryEntry { anchor: string; label: string; start: string; end: string; days: number; spent: number }

export interface BudgetReport {
  period: BudgetPeriod;
  start: string; // first local day of the period (YYYY-MM-DD)
  end: string; // last local day
  days: number;
  today: string; // user's local today
  spent: number; // REAL: bought items with a price
  previousSpent: number;
  planned: { min: number; max: number; mid: number; meals: number }; // ESTIMATE
  unpricedBought: number; // bought without a price → not counted in spent
  buckets: BudgetBucket[]; // days (week/month) or months (year)
  byCategory: { category: string; amount: number }[];
  topItems: { name: string; amount: number; count: number }[];
  history: BudgetHistoryEntry[]; // 6 periods, oldest → newest (last = this one)
}