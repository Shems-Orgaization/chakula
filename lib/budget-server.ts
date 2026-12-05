// lib/budget-server.ts
// Server only. One budget report for a week, month or year:
//   spent   = REAL money: bought items with a price, dated by checked_at in the user's time zone
//   planned = ESTIMATE: planned meals × recipe cost, scaled to planned servings
import type { createClient } from "@/lib/supabase/server";
import {
  scaledCost,
  type BudgetBucket,
  type BudgetHistoryEntry,
  type BudgetPeriod,
  type BudgetReport,
} from "@/lib/budget";

type Supabase = Awaited<ReturnType<typeof createClient>>;

const DAY = 86_400_000;
const PAGE = 1000; // Supabase returns at most 1000 rows per request
const CATEGORIES = new Set(["produce", "meat", "dairy", "pantry", "spices", "other"]);
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const toMs = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const toDate = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const addDays = (s: string, n: number) => toDate(toMs(s) + n * DAY);
const daysIn = (start: string, end: string) => Math.round((toMs(end) - toMs(start)) / DAY) + 1;
const cents = (kes: number) => Math.round(kes * 100);
const kes = (c: number) => c / 100;
const label = (s: string, o: Intl.DateTimeFormatOptions) =>
  new Date(toMs(s)).toLocaleDateString("en-KE", { ...o, timeZone: "UTC" });

/** Real calendar date, e.g. rejects 2026-02-30. */
export function isValidDate(s: string): boolean {
  return DATE_RE.test(s) && toDate(toMs(s)) === s;
}

/** A valid IANA time zone, or "UTC". */
export function safeTz(tz: unknown): string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

function localDayFn(tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  return (d: Date) => {
    const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  };
}

export const todayIn = (tz: string) => localDayFn(safeTz(tz))(new Date());

export function periodRange(period: BudgetPeriod, anchor: string): { start: string; end: string } {
  const d = new Date(toMs(anchor));
  if (period === "week") {
    const start = addDays(anchor, -((d.getUTCDay() + 6) % 7)); // Monday
    return { start, end: addDays(start, 6) };
  }
  if (period === "month") {
    return {
      start: toDate(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)),
      end: toDate(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)),
    };
  }
  return { start: `${d.getUTCFullYear()}-01-01`, end: `${d.getUTCFullYear()}-12-31` };
}

function shift(period: BudgetPeriod, anchor: string, n: number): string {
  if (period === "week") return addDays(anchor, 7 * n);
  const d = new Date(toMs(anchor));
  if (period === "month") return toDate(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  return `${d.getUTCFullYear() + n}-01-01`;
}

async function fetchAll(
  page: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
): Promise<unknown[] | null> {
  const out: unknown[] = [];
  for (let from = 0; from < 50_000; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) return null;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
  return out;
}

type ItemRow = {
  ingredient_name: string;
  quantity: number | null;
  actual_price: number | null;
  category: string | null;
  checked_at: string | null;
};
type RecipeCost = { cost_min_kes: number; cost_max_kes: number; servings: number };
type PlanRow = { plan_date: string; servings: number | null; recipes: RecipeCost | RecipeCost[] | null };

export async function getBudgetReport(
  supabase: Supabase,
  userId: string,
  period: BudgetPeriod,
  anchor: string,
  tzInput: string,
): Promise<{ ok: true; report: BudgetReport } | { ok: false }> {
  const tz = safeTz(tzInput);
  const localDay = localDayFn(tz);
  const { start, end } = periodRange(period, anchor);
  const oldest = periodRange(period, shift(period, anchor, -5)).start;
  // Padded by a day each side so every time zone is covered; exact local-day filtering is below.
  const from = `${addDays(oldest, -1)}T00:00:00Z`;
  const to = `${addDays(end, 2)}T00:00:00Z`;

  const [itemsRaw, plansRaw] = await Promise.all([
    fetchAll((a, b) =>
      supabase
        .from("user_shopping_items")
        .select("id,ingredient_name,quantity,actual_price,category,checked_at")
        .eq("user_id", userId)
        .eq("checked", true)
        .gte("checked_at", from)
        .lt("checked_at", to)
        .order("checked_at", { ascending: true })
        .order("id", { ascending: true })
        .range(a, b),
    ),
    fetchAll((a, b) =>
      supabase
        .from("user_meal_plans")
        .select("id,plan_date,servings,recipes:recipe_id(cost_min_kes,cost_max_kes,servings)")
        .eq("user_id", userId)
        .gte("plan_date", start)
        .lte("plan_date", end)
        .order("plan_date", { ascending: true })
        .order("id", { ascending: true })
        .range(a, b),
    ),
  ]);
  if (!itemsRaw || !plansRaw) return { ok: false };

  // Buckets: one per day (week, month) or per month (year). Money kept in cents.
  const bucketKey = (day: string) => (period === "year" ? day.slice(0, 7) : day);
  const buckets: BudgetBucket[] =
    period === "year"
      ? Array.from({ length: 12 }, (_, i) => {
          const s = `${start.slice(0, 4)}-${String(i + 1).padStart(2, "0")}-01`;
          return { key: s.slice(0, 7), label: label(s, { month: "short" }), days: daysIn(s, periodRange("month", s).end), spent: 0, planned: 0 };
        })
      : Array.from({ length: daysIn(start, end) }, (_, i) => {
          const day = addDays(start, i);
          return { key: day, label: period === "week" ? label(day, { weekday: "short" }) : String(Number(day.slice(8))), days: 1, spent: 0, planned: 0 };
        });
  const bucketCents = new Map(buckets.map((b) => [b.key, { spent: 0, planned: 0 }]));

  const history = Array.from({ length: 6 }, (_, i) => {
    const a = shift(period, anchor, i - 5);
    const r = periodRange(period, a);
    const name =
      period === "week" ? label(r.start, { day: "numeric", month: "short" })
      : period === "month" ? label(r.start, { month: "short", year: "numeric" })
      : r.start.slice(0, 4);
    return { anchor: a, label: name, start: r.start, end: r.end, days: daysIn(r.start, r.end), c: 0 };
  });

  let spent = 0;
  let unpricedBought = 0;
  const byCategory = new Map<string, number>();
  const byItem = new Map<string, { name: string; c: number; count: number }>();

  for (const row of itemsRaw as ItemRow[]) {
    if (!row.checked_at) continue;
    const day = localDay(new Date(row.checked_at));
    if (day < oldest || day > end) continue;
    if (row.actual_price === null) {
      if (day >= start) unpricedBought += 1;
      continue;
    }
    const c = cents(row.actual_price * (row.quantity ?? 1));
    const h = history.find((x) => day >= x.start && day <= x.end);
    if (h) h.c += c;
    if (day < start) continue;

    spent += c;
    const b = bucketCents.get(bucketKey(day));
    if (b) b.spent += c;
    const cat = row.category && CATEGORIES.has(row.category) ? row.category : "other";
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + c);
    const key = row.ingredient_name.trim().toLowerCase();
    const it = byItem.get(key) ?? { name: row.ingredient_name.trim(), c: 0, count: 0 };
    it.c += c;
    it.count += 1;
    byItem.set(key, it);
  }

  const planned = { min: 0, max: 0, midC: 0, meals: 0 };
  for (const p of plansRaw as PlanRow[]) {
    const r = Array.isArray(p.recipes) ? p.recipes[0] : p.recipes;
    if (!r) continue;
    const cost = scaledCost({ min: r.cost_min_kes, max: r.cost_max_kes }, r.servings, p.servings ?? 2);
    const midC = cents((cost.min + cost.max) / 2);
    planned.min += cost.min;
    planned.max += cost.max;
    planned.midC += midC;
    planned.meals += 1;
    const b = bucketCents.get(bucketKey(p.plan_date));
    if (b) b.planned += midC;
  }

  for (const b of buckets) {
    const c = bucketCents.get(b.key);
    b.spent = kes(c?.spent ?? 0);
    b.planned = kes(c?.planned ?? 0);
  }

  const historyOut: BudgetHistoryEntry[] = history.map(({ c, ...h }) => ({ ...h, spent: kes(c) }));

  return {
    ok: true,
    report: {
      period,
      start,
      end,
      days: daysIn(start, end),
      today: localDay(new Date()),
      spent: kes(spent),
      previousSpent: historyOut[4].spent,
      planned: { min: planned.min, max: planned.max, mid: kes(planned.midC), meals: planned.meals },
      unpricedBought,
      buckets,
      byCategory: [...byCategory.entries()].map(([category, c]) => ({ category, amount: kes(c) })).sort((a, b) => b.amount - a.amount),
      topItems: [...byItem.values()].sort((a, b) => b.c - a.c).slice(0, 5).map((i) => ({ name: i.name, amount: kes(i.c), count: i.count })),
      history: historyOut,
    },
  };
}