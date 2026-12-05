// components/views/budget.tsx
"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import {
  AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, Loader2, PiggyBank, RefreshCw, ShoppingBag,
  Sparkles, TrendingDown, TrendingUp, Utensils, Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { localDateStr } from "@/lib/dates";
import { formatKes, parseKes, type BudgetPeriod, type BudgetReport } from "@/lib/budget";
import { useAssistant } from "@/components/assistant-provider";

const PERIODS: { key: BudgetPeriod; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "year", label: "Year" },
];
const CATEGORY_LABELS: Record<string, string> = {
  produce: "Produce", meat: "Meat & Fish", dairy: "Dairy", pantry: "Pantry", spices: "Spices", other: "Other",
};
const COLORS = ["var(--primary)", "var(--highlight)", "var(--accent)", "var(--warm)", "var(--muted-foreground)", "var(--destructive)"];
const MAX_DAILY_BUDGET = 1_000_000; // same limit as Settings
const tooltipStyle = {
  background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, color: "var(--foreground)", fontSize: 12,
};

const browserTz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};
const ms = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};
const shiftDay = (s: string, n: number) => new Date(ms(s) + n * 86_400_000).toISOString().slice(0, 10);
const daysFrom = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86_400_000) + 1;
const fmtUtc = (s: string, o: Intl.DateTimeFormatOptions) =>
  new Date(ms(s)).toLocaleDateString("en-KE", { ...o, timeZone: "UTC" });
const shortKes = (n: number) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(Math.round(n)));
const round2 = (n: number) => Math.round(n * 100) / 100;

function periodTitle(r: BudgetReport) {
  if (r.period === "year") return r.start.slice(0, 4);
  if (r.period === "month") return fmtUtc(r.start, { month: "long", year: "numeric" });
  return `${fmtUtc(r.start, { day: "numeric", month: "short" })} – ${fmtUtc(r.end, { day: "numeric", month: "short", year: "numeric" })}`;
}

export function BudgetView({ userBudget, setUserBudget }: { userBudget: number; setUserBudget: (n: number) => void }) {
  const { openAssistant } = useAssistant();
  const [period, setPeriod] = useState<BudgetPeriod>("month");
  const [anchor, setAnchor] = useState(() => localDateStr());
  const [report, setReport] = useState<BudgetReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    (async () => {
      const res = await apiClient<BudgetReport>(
        `/api/budget?period=${period}&date=${anchor}&tz=${encodeURIComponent(browserTz())}`,
      );
      if (!active) return;
      if (res.ok) setReport(res.data);
      else toast.error(res.error);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [period, anchor, reloadKey]);

  const v = useMemo(() => {
    if (!report) return null;
    const budget = userBudget * report.days;
    const remaining = round2(budget - report.spent);
    const isCurrent = report.today >= report.start && report.today <= report.end;
    const isFuture = report.today < report.start;
    const elapsed = isCurrent ? daysFrom(report.start, report.today) : isFuture ? 0 : report.days;
    const expected = userBudget * elapsed;
    const over = budget > 0 && report.spent > budget;
    const change =
      report.previousSpent > 0 ? ((report.spent - report.previousSpent) / report.previousSpent) * 100 : null;
    const categoryTotal = report.byCategory.reduce((s, c) => s + c.amount, 0);
    const historyMax = Math.max(1, ...report.history.map((h) => Math.max(h.spent, userBudget * h.days)));
    const status = budget <= 0
      ? ""
      : over
        ? `Over by ${formatKes(round2(report.spent - budget))}`
        : isCurrent && report.spent > expected
          ? `${formatKes(round2(report.spent - expected))} ahead of pace`
          : `${formatKes(remaining)} left`;
    return {
      budget, remaining, isCurrent, isFuture, elapsed, over, change, categoryTotal, historyMax, status,
      usedPct: budget > 0 ? (report.spent / budget) * 100 : 0,
      barPct: budget > 0 ? Math.min(100, (report.spent / budget) * 100) : 0,
      pacePct: budget > 0 && isCurrent ? Math.min(100, (expected / budget) * 100) : null,
      dailyAvg: elapsed > 0 ? round2(report.spent / elapsed) : 0,
    };
  }, [report, userBudget]);

  const saveBudget = (e: FormEvent) => {
    e.preventDefault();
    if (budgetDraft === null) return;
    const n = parseKes(budgetDraft, MAX_DAILY_BUDGET);
    if (n === null) {
      toast.error("Enter a daily budget from 0 to 1,000,000.");
      return;
    }
    setUserBudget(Math.round(n));
    setBudgetDraft(null);
    toast.success(n > 0 ? `Daily budget set to ${formatKes(Math.round(n))}` : "Daily budget removed");
  };

  const ask = (prompt: string) => openAssistant({ page: "budget", prompt });

  if (!report || !v) {
    return loading ? (
      <div role="status" className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="h-64 animate-pulse rounded-3xl bg-secondary" />
        <div className="h-64 animate-pulse rounded-3xl bg-secondary" />
        <span className="sr-only">Loading your budget…</span>
      </div>
    ) : (
      <div role="alert" className="flex flex-col items-center gap-3 rounded-3xl border border-dashed border-border bg-card p-12 text-center">
        <p className="font-serif text-xl">We couldn&apos;t load your budget.</p>
        <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground hover:opacity-90">
          <RefreshCw className="size-4" /> Try again
        </button>
      </div>
    );
  }

  const noData = report.spent === 0 && report.planned.meals === 0;
  const unitWord = period === "year" ? "month" : "day";

  return (
    <div className="flex flex-col gap-6">
      {/* HEADER */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Know where your money goes</p>
          <h1 className="section-title mt-3">Budget.</h1>
        </div>
        <div role="group" aria-label="Period" className="flex gap-1 rounded-xl border border-border bg-card p-1">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              aria-pressed={period === p.key}
              onClick={() => setPeriod(p.key)}
              className={`rounded-lg px-4 py-1.5 text-sm font-semibold transition ${period === p.key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-secondary"}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </header>

      {/* PERIOD NAV */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-2 py-2">
        <button type="button" aria-label={`Previous ${period}`} disabled={loading} onClick={() => setAnchor(shiftDay(report.start, -1))} className="rounded-lg p-2 transition hover:bg-secondary disabled:opacity-50">
          <ChevronLeft className="size-5" />
        </button>
        <div className="text-center" aria-live="polite">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {v.isCurrent ? `This ${period}` : v.isFuture ? "Upcoming" : "Past"}
          </p>
          <p className="flex items-center justify-center gap-2 font-serif text-lg">
            {periodTitle(report)}
            {loading && <Loader2 className="size-4 animate-spin text-accent" aria-label="Loading" />}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {!v.isCurrent && (
            <button type="button" onClick={() => setAnchor(report.today)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-accent hover:bg-secondary">
              Today
            </button>
          )}
          <button type="button" aria-label={`Next ${period}`} disabled={loading || v.isFuture} onClick={() => setAnchor(shiftDay(report.end, 1))} className="rounded-lg p-2 transition hover:bg-secondary disabled:opacity-50">
            <ChevronRight className="size-5" />
          </button>
        </div>
      </div>

      {/* HERO + KPIs */}
      <section className={`grid gap-4 transition-opacity lg:grid-cols-[1.4fr_1fr] ${loading ? "opacity-60" : ""}`}>
        <div className="relative isolate overflow-hidden rounded-3xl bg-primary p-6 text-primary-foreground sm:p-7">
          <div aria-hidden className="absolute -right-16 -top-16 -z-10 size-56 rounded-full bg-highlight/25 blur-3xl" />
          <p className="flex items-center gap-2 text-sm font-semibold text-primary-foreground/80">
            <Wallet className="size-4" /> Spent {v.isCurrent ? `so far this ${period}` : `this ${period}`}
          </p>
          <p className="mt-2 font-serif text-5xl leading-none sm:text-6xl">{formatKes(report.spent)}</p>
          {v.change !== null && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-primary-foreground/10 px-3 py-1 text-xs font-semibold">
              {v.change > 0 ? <TrendingUp className="size-3.5" /> : <TrendingDown className="size-3.5" />}
              {Math.abs(Math.round(v.change))}% {v.change > 0 ? "more" : "less"} than last {period} ({formatKes(report.previousSpent)})
            </p>
          )}

          {v.budget > 0 ? (
            <div className="mt-6">
              <div className="flex justify-between gap-3 text-xs font-semibold text-primary-foreground/85">
                <span>{Math.round(v.usedPct)}% of {formatKes(v.budget)}</span>
                <span className={v.over ? "text-warm" : ""}>{v.status}</span>
              </div>
              <div
                role="progressbar"
                aria-label={`Spent ${formatKes(report.spent)} of ${formatKes(v.budget)}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(v.barPct)}
                className="relative mt-2 h-3 rounded-full bg-primary-foreground/15"
              >
                <div className={`h-full rounded-full transition-all duration-500 ${v.over ? "bg-warm" : "bg-highlight"}`} style={{ width: `${v.barPct}%` }} />
                {v.pacePct !== null && (
                  <span aria-hidden className="absolute -top-1 h-5 w-0.5 rounded bg-primary-foreground" style={{ left: `${v.pacePct}%` }} />
                )}
              </div>
              {v.pacePct !== null && (
                <p className="mt-2 text-[11px] text-primary-foreground/70">The white mark shows where you should be today at your daily budget.</p>
              )}
            </div>
          ) : (
            <p className="mt-6 text-sm text-primary-foreground/80">Set a daily budget to see how this {period} is going.</p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3">
          <div className="col-span-2 rounded-2xl border border-border bg-card p-4">
            <dt className="flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
              <span className="flex items-center gap-1.5"><PiggyBank className="size-3.5" /> Daily budget</span>
              {budgetDraft === null && (
                <button type="button" onClick={() => setBudgetDraft(userBudget ? String(userBudget) : "")} className="font-semibold text-accent hover:underline">
                  Edit
                </button>
              )}
            </dt>
            {budgetDraft !== null ? (
              <form onSubmit={saveBudget} className="mt-2 flex gap-2">
                <label className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-accent bg-background px-3">
                  <span className="text-xs font-semibold text-muted-foreground">KES</span>
                  <input
                    autoFocus
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={1}
                    aria-label="Daily food budget in Kenyan shillings"
                    value={budgetDraft}
                    onChange={(e) => setBudgetDraft(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setBudgetDraft(null)}
                    className="w-full bg-transparent font-bold outline-none"
                  />
                </label>
                <button type="submit" className="rounded-xl bg-accent px-4 text-sm font-semibold text-accent-foreground">Save</button>
              </form>
            ) : (
              <dd className="mt-1 text-lg font-bold">
                {formatKes(userBudget)}<span className="text-sm font-medium text-muted-foreground"> /day · {formatKes(v.budget)} this {period}</span>
              </dd>
            )}
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <dt className="text-xs font-semibold text-muted-foreground">{v.over ? "Over budget" : "Remaining"}</dt>
            <dd className={`mt-1 truncate text-lg font-bold ${v.over ? "text-destructive" : ""}`}>
              {v.budget > 0 ? formatKes(Math.abs(v.remaining)) : "—"}
            </dd>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4">
            <dt className="text-xs font-semibold text-muted-foreground">Daily average</dt>
            <dd className="mt-1 truncate text-lg font-bold">{v.elapsed > 0 ? formatKes(v.dailyAvg) : "—"}</dd>
          </div>
          <div className="col-span-2 rounded-2xl border border-border bg-card p-4">
            <dt className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Utensils className="size-3.5" /> Planned meals (estimate)
            </dt>
            <dd className="mt-1 text-lg font-bold">
              ≈ {formatKes(report.planned.mid)}
              <span className="text-sm font-medium text-muted-foreground"> · {report.planned.meals} meal{report.planned.meals === 1 ? "" : "s"} · range {formatKes(report.planned.min)}–{formatKes(report.planned.max)}</span>
            </dd>
          </div>
        </dl>
      </section>

      {report.unpricedBought > 0 && (
        <p className="flex items-start gap-2 rounded-2xl border border-warm/30 bg-warm/5 px-4 py-3 text-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warm" />
          {report.unpricedBought} item{report.unpricedBought === 1 ? "" : "s"} bought this {period} {report.unpricedBought === 1 ? "has" : "have"} no price, so real spending is higher than shown. Add prices in your shopping lists.
        </p>
      )}

      {/* SPENDING OVER TIME */}
      <section className="rounded-3xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-serif text-2xl">Spending over time</h2>
            <p className="text-sm text-muted-foreground">What you bought vs what your planned meals should cost, by {unitWord}.</p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary" /> Spent</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-highlight" /> Planned ≈</span>
            {period !== "year" && userBudget > 0 && (
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-warm" /> Daily budget</span>
            )}
          </div>
        </div>
        <div className="mt-5 h-64 sm:h-72" role="img" aria-label={`Bar chart of spending per ${unitWord}. Total spent ${formatKes(report.spent)}.`}>
          {noData ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 rounded-2xl bg-secondary/50 text-center">
              <CalendarDays className="size-8 text-muted-foreground/50" />
              <p className="font-serif text-lg">Nothing recorded this {period}</p>
              <p className="max-w-xs text-xs text-muted-foreground">Tick items as bought (with a price) in your lists, or plan meals, and they will show here.</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={report.buckets} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} interval={period === "month" ? 2 : 0} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(n) => shortKes(Number(n))} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                <Tooltip
                  cursor={{ fill: "var(--secondary)" }}
                  contentStyle={tooltipStyle}
                  formatter={(value, name) => [formatKes(Number(value)), name === "spent" ? "Spent" : "Planned meals ≈"]}
                />
                {period !== "year" && userBudget > 0 && <ReferenceLine y={userBudget} stroke="var(--warm)" strokeDasharray="4 4" />}
                <Bar dataKey="spent" name="spent" fill="var(--primary)" radius={[6, 6, 0, 0]} maxBarSize={26} />
                <Bar dataKey="planned" name="planned" fill="var(--highlight)" radius={[6, 6, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </section>

      {/* CATEGORIES + TOP ITEMS */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-3xl border border-border bg-card p-5 sm:p-6">
          <h2 className="font-serif text-2xl">Where it went</h2>
          {report.byCategory.length === 0 ? (
            <p className="mt-4 rounded-2xl bg-secondary/50 p-6 text-center text-sm text-muted-foreground">No priced purchases this {period} yet.</p>
          ) : (
            <div className="mt-4 grid items-center gap-5 sm:grid-cols-[180px_1fr]">
              <div className="relative mx-auto size-44" role="img" aria-label="Spending by category">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={report.byCategory} dataKey="amount" nameKey="category" innerRadius="64%" outerRadius="100%" paddingAngle={2} stroke="none">
                      {report.byCategory.map((c, i) => <Cell key={c.category} fill={COLORS[i % COLORS.length]} />)}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(value, name) => [formatKes(Number(value)), CATEGORY_LABELS[String(name)] ?? String(name)]} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[11px] font-semibold text-muted-foreground">Total</span>
                  <span className="text-sm font-bold">{formatKes(v.categoryTotal)}</span>
                </div>
              </div>
              <ul className="space-y-2">
                {report.byCategory.map((c, i) => (
                  <li key={c.category} className="flex items-center gap-3 text-sm">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                    <span className="flex-1 truncate">{CATEGORY_LABELS[c.category] ?? c.category}</span>
                    <span className="text-xs text-muted-foreground">{Math.round((c.amount / Math.max(v.categoryTotal, 0.01)) * 100)}%</span>
                    <span className="w-24 text-right font-semibold">{formatKes(c.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-border bg-card p-5 sm:p-6">
          <h2 className="font-serif text-2xl">Biggest buys</h2>
          {report.topItems.length === 0 ? (
            <p className="mt-4 rounded-2xl bg-secondary/50 p-6 text-center text-sm text-muted-foreground">Your top items will show here.</p>
          ) : (
            <ol className="mt-4 space-y-3">
              {report.topItems.map((it, i) => (
                <li key={it.name} className="flex items-center gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-secondary font-serif text-sm">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{it.name}</span>
                    <span className="block text-xs text-muted-foreground">Bought {it.count}×</span>
                  </span>
                  <span className="text-sm font-bold">{formatKes(it.amount)}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </section>

      {/* HISTORY */}
      <section className="rounded-3xl border border-border bg-card p-5 sm:p-6">
        <h2 className="font-serif text-2xl">History</h2>
        <p className="text-sm text-muted-foreground">Your last 6 {period}s. Tap one to open it.</p>
        <ul className="mt-4 space-y-2">
          {[...report.history].reverse().map((h) => {
            const hb = userBudget * h.days;
            const selected = h.start === report.start;
            const over = hb > 0 && h.spent > hb;
            return (
              <li key={h.start}>
                <button
                  type="button"
                  onClick={() => setAnchor(h.anchor)}
                  aria-current={selected ? "true" : undefined}
                  className={`grid w-full grid-cols-[88px_1fr_auto] items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-secondary ${selected ? "bg-secondary" : ""}`}
                >
                  <span className="text-sm font-semibold">{h.label}</span>
                  <span className="relative h-2.5 overflow-hidden rounded-full bg-secondary">
                    <span className={`absolute inset-y-0 left-0 rounded-full ${over ? "bg-warm" : "bg-primary"}`} style={{ width: `${(h.spent / v.historyMax) * 100}%` }} />
                    {hb > 0 && <span aria-hidden className="absolute inset-y-0 w-0.5 bg-foreground/60" style={{ left: `${(hb / v.historyMax) * 100}%` }} />}
                  </span>
                  <span className={`text-sm font-bold ${over ? "text-warm" : ""}`}>{formatKes(h.spent)}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {userBudget > 0 && <p className="mt-3 text-xs text-muted-foreground">The thin line on each bar is your budget for that {period}.</p>}
      </section>

      {/* ASSISTANT */}
      <section className="flex flex-col gap-3 rounded-3xl border border-accent/30 bg-accent/5 p-5 sm:flex-row sm:items-center sm:p-6">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          <Sparkles className="size-5" />
        </span>
        <div className="flex-1">
          <p className="font-serif text-xl">Ask PikaPlan about your money</p>
          <p className="text-sm text-muted-foreground">It reads your real spending, never guesses it.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => ask("How is my spending this week and this month? Use my real numbers.")} className="rounded-full border border-border bg-card px-4 py-2 text-xs font-semibold hover:bg-secondary">
            How am I doing?
          </button>
          <button type="button" onClick={() => ask("Where is most of my money going, and how can I spend less next week?")} className="rounded-full border border-border bg-card px-4 py-2 text-xs font-semibold hover:bg-secondary">
            Where can I save?
          </button>
        </div>
      </section>

      <p className="flex items-start gap-2 px-1 text-xs text-muted-foreground">
        <ShoppingBag className="mt-0.5 size-3.5 shrink-0" />
        Spent = items you ticked as bought, with a price, on the day you ticked them. Planned meals are estimates from recipe costs and are never added to Spent.
      </p>
    </div>
  );
}