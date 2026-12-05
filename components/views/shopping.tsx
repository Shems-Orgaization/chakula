// components/views/shopping.tsx
"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertTriangle, Archive, CalendarDays, CalendarRange, Check, CheckCircle2, ChevronDown, Circle,
  Drumstick, Edit3, Flame, Leaf, Loader2, Milk, MoreVertical, Package, PartyPopper, Pin, Plus,
  Search, ShoppingCart, Sparkles, Trash2, Wallet, Wheat, X, Zap, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { localDateStr } from "@/lib/dates";
import { useAssistant } from "@/components/assistant-provider";
import { useEscape } from "@/lib/use-escape";
import {
  estimateLine, formatKes, fromCents, lineCents, listTotals, parseKes,
  MAX_LIST_BUDGET, MAX_PRICE, MAX_QTY,
} from "@/lib/budget";
import { BudgetView } from "@/components/views/budget";

type Period = "today" | "week" | "month" | "custom" | "event";
type Filter = "all" | "pending" | "done";
type EditField = "name" | "qty" | "price";
interface Edit { id: string; field: EditField; value: string }

interface ShoppingList {
  id: string;
  name: string;
  period_type: Period;
  start_date: string;
  end_date: string | null;
  budget: number;
  notes: string | null;
  archived: boolean;
  color: string;
}

interface ShoppingItem {
  id: string;
  list_id: string | null;
  ingredient_name: string;
  quantity: number | null;
  unit: string | null;
  checked: boolean;
  checked_at: string | null;
  source: "manual" | "recipe";
  category: string;
  actual_price: number | null;
}

type ItemPatch = Partial<Pick<ShoppingItem, "checked" | "ingredient_name" | "quantity" | "actual_price">>;

interface ShoppingProps {
  items: string[];
  setItems: (items: string[] | ((prev: string[]) => string[])) => void;
  userBudget: number;
  setUserBudget: (n: number) => void;
}

const CATEGORIES: { key: string; label: string; icon: LucideIcon }[] = [
  { key: "all", label: "All", icon: ShoppingCart },
  { key: "produce", label: "Produce", icon: Leaf },
  { key: "meat", label: "Meat & Fish", icon: Drumstick },
  { key: "dairy", label: "Dairy", icon: Milk },
  { key: "pantry", label: "Pantry", icon: Wheat },
  { key: "spices", label: "Spices", icon: Flame },
  { key: "other", label: "Other", icon: Package },
];
const CATEGORY_ORDER = ["produce", "meat", "dairy", "pantry", "spices", "other"];
const categoryOf = (c: string) => (CATEGORY_ORDER.includes(c) ? c : "other");

const PERIODS: { key: Period; label: string; desc: string; icon: LucideIcon }[] = [
  { key: "today", label: "Today", desc: "Quick shopping run", icon: Zap },
  { key: "week", label: "This week", desc: "Weekly groceries", icon: CalendarDays },
  { key: "month", label: "This month", desc: "Monthly restock", icon: CalendarRange },
  { key: "event", label: "Event", desc: "Party or celebration", icon: PartyPopper },
  { key: "custom", label: "Custom", desc: "Any date range", icon: Pin },
];
const periodIcon = (p: Period) => PERIODS.find((x) => x.key === p)?.icon ?? Pin;

const fmtDay = (s: string) =>
  new Date(`${s}T00:00:00`).toLocaleDateString("en-KE", { month: "short", day: "numeric" });

const periodLabel = (l: ShoppingList) => {
  if (l.period_type === "today") return "Today";
  if (l.end_date && l.end_date !== l.start_date) return `${fmtDay(l.start_date)} – ${fmtDay(l.end_date)}`;
  return fmtDay(l.start_date);
};

const isActive = (l: ShoppingList) => {
  const t = localDateStr();
  return l.end_date ? l.start_date <= t && t <= l.end_date : l.start_date === t;
};

/** End date for a new list. Uses local dates so the day never shifts. */
function endFor(period: Period, start: string, end: string): string | null {
  if (end) return end;
  if (period === "today") return start;
  const d = new Date(`${start}T00:00:00`);
  if (period === "week") {
    d.setDate(d.getDate() + 6);
    return localDateStr(d);
  }
  if (period === "month") {
    d.setMonth(d.getMonth() + 1);
    d.setDate(d.getDate() - 1);
    return localDateStr(d);
  }
  return null;
}

const card = "rounded-3xl border border-border bg-card";

export function Shopping({ setItems, userBudget, setUserBudget }: ShoppingProps) {
  const [tab, setTab] = useState<"lists" | "budget">("lists");
  const tabs = [
    { key: "lists", label: "Lists", Icon: ShoppingCart },
    { key: "budget", label: "Budget", Icon: Wallet },
  ] as const;
  return (
    <div className="flex flex-col gap-6">
      <div role="tablist" aria-label="Shopping sections" className="flex w-full gap-1 rounded-2xl border border-border bg-card p-1 sm:w-fit">
        {tabs.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition sm:flex-none ${tab === key ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-secondary hover:text-foreground"}`}
          >
            <Icon className="size-4" /> {label}
          </button>
        ))}
      </div>
      <div hidden={tab !== "lists"}>
        <ShoppingLists setItems={setItems} />
      </div>
      {tab === "budget" && <BudgetView userBudget={userBudget} setUserBudget={setUserBudget} />}
    </div>
  );
}

function ShoppingLists({ setItems: setLegacyItems }: Pick<ShoppingProps, "setItems">) {
  const { openAssistant } = useAssistant();
  const [lists, setLists] = useState<ShoppingList[]>([]);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [items, setItems] = useState<ShoppingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [pending, setPending] = useState<Set<string>>(() => new Set());

  const [input, setInput] = useState("");
  const [adding, setAdding] = useState(false);
  const [say, setSay] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [category, setCategory] = useState("all");

  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [createPreset, setCreatePreset] = useState<{ name: string; period: Period } | null>(null);
  const [listBusy, setListBusy] = useState<"rename" | "archive" | "delete" | null>(null);
  const [renameValue, setRenameValue] = useState<string | null>(null);
  const [budgetValue, setBudgetValue] = useState<string | null>(null);
  const [savingBudget, setSavingBudget] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [editing, setEditing] = useState<Edit | null>(null);
  const editRef = useRef<Edit | null>(null);

  useEscape(() => {
    setPickerOpen(false);
    setMenuOpen(false);
  });

  const activeList = lists.find((l) => l.id === activeListId) ?? null;
  const totals = useMemo(() => listTotals(items, activeList?.budget ?? 0), [items, activeList?.budget]);

  // ---------- LOAD ----------
  useEffect(() => {
    let active = true;
    (async () => {
      const res = await apiClient<{ lists?: ShoppingList[] }>("/api/shopping-lists");
      if (!active) return;
      if (res.ok) {
        const fetched = res.data.lists ?? [];
        setLists(fetched);
        setActiveListId(fetched.find(isActive)?.id ?? fetched[0]?.id ?? null);
      } else {
        toast.error(res.error);
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!activeListId) {
      setItems([]);
      return;
    }
    let active = true;
    setItemsLoading(true);
    (async () => {
      const res = await apiClient<{ items?: ShoppingItem[] }>(`/api/shopping?list_id=${activeListId}`);
      if (!active) return;
      if (res.ok) setItems(res.data.items ?? []);
      else {
        setItems([]);
        toast.error(res.error);
      }
      setItemsLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [activeListId]);

  // Keeps the topbar badge in sync with the active list.
  useEffect(() => {
    if (loading || itemsLoading) return;
    setLegacyItems(items.filter((i) => !i.checked).map((i) => i.ingredient_name));
  }, [items, loading, itemsLoading, setLegacyItems]);

  // ---------- HELPERS ----------
  const mark = (id: string, on: boolean) =>
    setPending((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const selectList = (id: string) => {
    setActiveListId(id);
    setPickerOpen(false);
    setCategory("all");
    setFilter("all");
    setSearch("");
    setRenameValue(null);
    setBudgetValue(null);
    editRef.current = null;
    setEditing(null);
  };

  const dropList = (id: string) => {
    const rest = lists.filter((l) => l.id !== id);
    setLists(rest);
    if (activeListId === id) setActiveListId(rest.find(isActive)?.id ?? rest[0]?.id ?? null);
  };

  // ---------- LIST ACTIONS ----------
  const updateList = async (id: string, updates: { name?: string; budget?: number }) => {
    const res = await apiClient<{ list: ShoppingList }>("/api/shopping-lists", {
      method: "PATCH",
      body: JSON.stringify({ id, ...updates }),
    });
    if (res.ok) {
      setLists((prev) => prev.map((l) => (l.id === id ? res.data.list : l)));
      return true;
    }
    toast.error(res.error);
    return false;
  };

  const saveRename = async () => {
    if (!activeList || renameValue === null || listBusy) return;
    const name = renameValue.trim().slice(0, 80);
    if (!name) {
      toast.error("List name can't be empty.");
      return;
    }
    if (name === activeList.name) {
      setRenameValue(null);
      return;
    }
    setListBusy("rename");
    const ok = await updateList(activeList.id, { name });
    setListBusy(null);
    if (ok) {
      setRenameValue(null);
      toast.success("List renamed");
    }
  };

  const saveBudget = async () => {
    if (!activeList || budgetValue === null || savingBudget) return;
    const amount = parseKes(budgetValue, MAX_LIST_BUDGET);
    if (amount === null) {
      toast.error("Enter a budget from 0 to 10,000,000.");
      return;
    }
    if (amount === activeList.budget) {
      setBudgetValue(null);
      return;
    }
    setSavingBudget(true);
    const ok = await updateList(activeList.id, { budget: amount });
    setSavingBudget(false);
    if (ok) {
      setBudgetValue(null);
      toast.success(amount > 0 ? `Budget set to ${formatKes(amount)}` : "Budget removed");
    }
  };

  const archiveList = async () => {
    if (!activeList || listBusy) return;
    setMenuOpen(false);
    if (!confirm(`Archive "${activeList.name}"? It leaves this page. Its items and spending are kept.`)) return;
    setListBusy("archive");
    const res = await apiClient(`/api/shopping-lists?id=${activeList.id}&archive=true`, { method: "DELETE" });
    setListBusy(null);
    if (!res.ok) return void toast.error(res.error);
    dropList(activeList.id);
    toast.success("List archived");
  };

  const deleteList = async () => {
    if (!activeList || listBusy) return;
    setMenuOpen(false);
    if (!confirm(`Delete "${activeList.name}" and its items? Bought items with prices stay in your Budget history. This cannot be undone.`)) return;
    setListBusy("delete");
    const res = await apiClient(`/api/shopping-lists?id=${activeList.id}`, { method: "DELETE" });
    setListBusy(null);
    if (!res.ok) return void toast.error(res.error);
    dropList(activeList.id);
    toast.success("List deleted");
  };

  // ---------- ITEM ACTIONS ----------
  const addItem = async (e: FormEvent) => {
    e.preventDefault();
    const name = input.trim().slice(0, 120);
    if (!name || adding || !activeListId) return;
    if (items.some((i) => !i.checked && i.ingredient_name.trim().toLowerCase() === name.toLowerCase())) {
      toast("Already on this list");
      setInput("");
      return;
    }
    setAdding(true);
    const res = await apiClient<{ item: ShoppingItem }>("/api/shopping", {
      method: "POST",
      body: JSON.stringify({ ingredient_name: name, list_id: activeListId }),
    });
    setAdding(false);
    if (!res.ok) return void toast.error(res.error);
    setItems((prev) => [res.data.item, ...prev]);
    setInput("");
  };

  const patchItem = async (id: string, updates: ItemPatch) => {
    const before = items.find((i) => i.id === id);
    if (!before || pending.has(id)) return;
    mark(id, true);
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...updates } : i)));
    const res = await apiClient<{ item: ShoppingItem }>("/api/shopping", {
      method: "PATCH",
      body: JSON.stringify({ id, ...updates }),
    });
    if (res.ok) setItems((prev) => prev.map((i) => (i.id === id ? res.data.item : i)));
    else {
      setItems((prev) => prev.map((i) => (i.id === id ? before : i)));
      toast.error(res.error);
    }
    mark(id, false);
  };

  const deleteItem = async (item: ShoppingItem) => {
    if (pending.has(item.id)) return;
    const cents = lineCents(item);
    if (item.checked && cents) {
      const ok = confirm(
        `Remove ${item.ingredient_name}? Its ${formatKes(fromCents(cents))} will no longer count as spent.`,
      );
      if (!ok) return;
    }
    mark(item.id, true);
    const res = await apiClient(`/api/shopping?id=${item.id}`, { method: "DELETE" });
    if (res.ok) setItems((prev) => prev.filter((i) => i.id !== item.id));
    else toast.error(res.error);
    mark(item.id, false);
  };

  const clearBought = async () => {
    const bought = items.filter((i) => i.checked).length;
    if (!activeListId || clearing || bought === 0) return;
    if (!confirm(`Remove ${bought} bought item${bought === 1 ? "" : "s"} from this list? Their spending stays in your Budget history.`)) return;
    setClearing(true);
    const res = await apiClient(`/api/shopping?clear_checked=true&list_id=${activeListId}`, { method: "DELETE" });
    setClearing(false);
    if (!res.ok) return void toast.error(res.error);
    setItems((prev) => prev.filter((i) => !i.checked));
    toast.success("Bought items cleared");
  };

  // ---------- INLINE EDIT ----------
  const startEdit = (item: ShoppingItem, field: EditField) => {
    const value =
      field === "name"
        ? item.ingredient_name
        : field === "qty"
          ? item.quantity === null ? "" : String(item.quantity)
          : item.actual_price === null ? "" : String(item.actual_price);
    const next = { id: item.id, field, value };
    editRef.current = next;
    setEditing(next);
  };

  const cancelEdit = () => {
    editRef.current = null;
    setEditing(null);
  };

  // Reads the ref, so Enter followed by the blur that comes after it only saves once.
  const commitEdit = async () => {
    const edit = editRef.current;
    if (!edit) return;
    cancelEdit();
    const item = items.find((i) => i.id === edit.id);
    if (!item) return;
    const v = edit.value.trim();

    if (edit.field === "name") {
      if (!v || v === item.ingredient_name) return;
      return patchItem(item.id, { ingredient_name: v.slice(0, 120) });
    }

    const num = v === "" ? null : Number(v);
    if (edit.field === "price") {
      if (num !== null && (!Number.isFinite(num) || num < 0 || num > MAX_PRICE)) {
        toast.error("Enter a price from 0 to 1,000,000.");
        return;
      }
      const price = num === null ? null : Math.round(num * 100) / 100;
      if (price === item.actual_price) return;
      return patchItem(item.id, { actual_price: price });
    }

    if (num !== null && (!Number.isFinite(num) || num <= 0 || num > MAX_QTY)) {
      toast.error("Quantity must be more than 0.");
      return;
    }
    if (num === item.quantity) return;
    return patchItem(item.id, { quantity: num });
  };

  const editInput = (label: string, numeric: boolean, className: string) => (
    <input
      autoFocus
      aria-label={label}
      type={numeric ? "number" : "text"}
      inputMode={numeric ? "decimal" : undefined}
      min={numeric ? 0 : undefined}
      step={numeric ? "any" : undefined}
      value={editing?.value ?? ""}
      onChange={(e) => {
        if (!editRef.current) return;
        const next = { ...editRef.current, value: e.target.value };
        editRef.current = next;
        setEditing(next);
      }}
      onBlur={() => void commitEdit()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void commitEdit();
        }
        if (e.key === "Escape") {
          e.stopPropagation();
          cancelEdit();
        }
      }}
      className={className}
    />
  );
  const isEditing = (id: string, field: EditField) => editing?.id === id && editing.field === field;

  // ---------- DERIVED ----------
  const total = items.length;
  const done = items.filter((i) => i.checked).length;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (filter === "all" || (filter === "done" ? i.checked : !i.checked)) &&
        (category === "all" || categoryOf(i.category) === category) &&
        (!q || i.ingredient_name.toLowerCase().includes(q)),
    );
  }, [items, filter, category, search]);

  const grouped = useMemo(() => {
    const groups: Record<string, ShoppingItem[]> = {};
    for (const item of filtered) (groups[categoryOf(item.category)] ??= []).push(item);
    for (const key of Object.keys(groups)) {
      groups[key].sort((a, b) =>
        a.checked !== b.checked ? (a.checked ? 1 : -1) : a.ingredient_name.localeCompare(b.ingredient_name),
      );
    }
    return groups;
  }, [filtered]);

  // ---------- RENDER ----------
  if (loading) {
    return (
      <div role="status" className="flex justify-center py-20">
        <Loader2 className="size-8 animate-spin text-accent" />
        <span className="sr-only">Loading your shopping lists…</span>
      </div>
    );
  }

  const modal = createPreset && (
    <CreateListModal
      preset={createPreset}
      onClose={() => setCreatePreset(null)}
      onCreated={(list) => {
        setLists((prev) => [list, ...prev]);
        setCreatePreset(null);
        selectList(list.id);
      }}
    />
  );

  if (lists.length === 0 || !activeList) {
    return (
      <div className="flex flex-col gap-6">
        <header>
          <p className="eyebrow">Shop smart, spend less</p>
          <h1 className="section-title mt-3">Shopping.</h1>
        </header>
        <div className={`${card} flex flex-col items-center gap-5 p-10 text-center sm:p-16`}>
          <span className="flex size-16 items-center justify-center rounded-2xl bg-accent/10 text-accent">
            <ShoppingCart className="size-8" />
          </span>
          <div>
            <p className="font-serif text-2xl">Start your first list</p>
            <p className="mt-1 text-sm text-muted-foreground">Set a budget, tick items as you buy them, and see exactly what you spent.</p>
          </div>
          <div className="grid w-full max-w-lg grid-cols-2 gap-2 sm:grid-cols-4">
            {PERIODS.filter((p) => p.key !== "custom").map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() =>
                  setCreatePreset({
                    period: p.key,
                    name: p.key === "today" ? "Quick run" : p.key === "week" ? "Weekly groceries" : p.key === "month" ? "Monthly restock" : "",
                  })
                }
                className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-background p-4 text-sm font-semibold transition hover:border-accent hover:text-accent"
              >
                <p.icon className="size-5" />
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {modal}
      </div>
    );
  }

  const ActiveIcon = periodIcon(activeList.period_type);
  const hasBudget = totals.budget > 0;
  const scale = Math.max(totals.budget, totals.planned, 1);
  const spentPct = (totals.spent / scale) * 100;
  const toBuyPct = (totals.toBuy / scale) * 100;
  const budgetMark = totals.overBudget ? (totals.budget / scale) * 100 : null;
  const progress = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <div className="flex flex-col gap-6">
      {/* HEADER */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Shop smart, spend less</p>
          <h1 className="section-title mt-3">Shopping.</h1>
        </div>
        <button
          type="button"
          onClick={() => setCreatePreset({ name: "", period: "week" })}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-foreground transition hover:opacity-90"
        >
          <Plus className="size-4" /> New list
        </button>
      </header>

      {/* LIST SWITCHER */}
      <div className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={pickerOpen}
            onClick={() => setPickerOpen((o) => !o)}
            className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left transition hover:border-accent/50"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
              <ActiveIcon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold">{activeList.name}</span>
              <span className="flex items-center gap-2 text-xs text-muted-foreground">
                {periodLabel(activeList)}
                {isActive(activeList) && <span className="rounded-full bg-accent/10 px-2 py-0.5 font-semibold text-accent">Active</span>}
              </span>
            </span>
            <ChevronDown className={`size-4 shrink-0 transition ${pickerOpen ? "rotate-180" : ""}`} />
          </button>
          {pickerOpen && (
            <>
              <button type="button" tabIndex={-1} aria-hidden className="fixed inset-0 z-30 cursor-default" onClick={() => setPickerOpen(false)} />
              <div className="absolute z-40 mt-2 w-full overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
                <div className="max-h-80 overflow-y-auto p-1.5">
                  {lists.map((l) => {
                    const Icon = periodIcon(l.period_type);
                    const sel = l.id === activeListId;
                    return (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => selectList(l.id)}
                        aria-current={sel ? "true" : undefined}
                        className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-secondary ${sel ? "bg-accent/5" : ""}`}
                      >
                        <Icon className="size-4 shrink-0 text-accent" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{l.name}</span>
                          <span className="block text-xs text-muted-foreground">
                            {periodLabel(l)}
                            {l.budget > 0 && ` · ${formatKes(l.budget)}`}
                          </span>
                        </span>
                        {sel && <Check className="size-4 shrink-0 text-accent" />}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    setCreatePreset({ name: "", period: "week" });
                  }}
                  className="flex w-full items-center gap-2 border-t border-border px-4 py-3 text-sm font-semibold text-accent transition hover:bg-secondary"
                >
                  <Plus className="size-4" /> Create new list
                </button>
              </div>
            </>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            aria-label="List options"
            aria-expanded={menuOpen}
            disabled={listBusy !== null}
            onClick={() => setMenuOpen((o) => !o)}
            className="flex size-[66px] items-center justify-center rounded-2xl border border-border bg-card transition hover:border-accent/50 disabled:opacity-60"
          >
            {listBusy === "archive" || listBusy === "delete" ? <Loader2 className="size-4 animate-spin" /> : <MoreVertical className="size-4" />}
          </button>
          {menuOpen && (
            <>
              <button type="button" tabIndex={-1} aria-hidden className="fixed inset-0 z-30 cursor-default" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 z-40 mt-2 w-48 overflow-hidden rounded-2xl border border-border bg-card p-1.5 shadow-xl">
                <button type="button" onClick={() => { setMenuOpen(false); setRenameValue(activeList.name); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm transition hover:bg-secondary">
                  <Edit3 className="size-4" /> Rename
                </button>
                <button type="button" onClick={() => void archiveList()} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm transition hover:bg-secondary">
                  <Archive className="size-4" /> Archive
                </button>
                <button type="button" onClick={() => void deleteList()} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-destructive transition hover:bg-destructive/10">
                  <Trash2 className="size-4" /> Delete
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {renameValue !== null && (
        <form onSubmit={(e) => { e.preventDefault(); void saveRename(); }} className="flex gap-2">
          <label htmlFor="rename-list" className="sr-only">List name</label>
          <input
            id="rename-list"
            autoFocus
            maxLength={80}
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setRenameValue(null)}
            className="h-11 flex-1 rounded-xl border border-accent bg-background px-4 text-sm outline-none"
          />
          <button type="button" onClick={() => setRenameValue(null)} className="h-11 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary">Cancel</button>
          <button type="submit" disabled={listBusy === "rename"} className="inline-flex h-11 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-accent-foreground disabled:opacity-60">
            {listBusy === "rename" && <Loader2 className="size-4 animate-spin" />} Save
          </button>
        </form>
      )}

      {/* MONEY SUMMARY */}
      <section aria-labelledby="money-title" className={`${card} overflow-hidden`}>
        <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1.3fr_1fr]">
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-3">
              <h2 id="money-title" className="eyebrow flex items-center gap-2"><Wallet className="size-4" /> List budget</h2>
              {budgetValue === null && (
                <button type="button" onClick={() => setBudgetValue(hasBudget ? String(totals.budget) : "")} className="text-sm font-semibold text-accent hover:underline">
                  {hasBudget ? "Edit budget" : "Set budget"}
                </button>
              )}
            </div>

            {budgetValue !== null ? (
              <form onSubmit={(e) => { e.preventDefault(); void saveBudget(); }} className="mt-3 flex flex-wrap gap-2">
                <label className="flex h-12 flex-1 items-center gap-2 rounded-xl border border-accent bg-background px-3">
                  <span className="text-sm font-semibold text-muted-foreground">KES</span>
                  <input
                    autoFocus
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    aria-label="List budget in Kenyan shillings"
                    placeholder="e.g. 3000 (empty removes it)"
                    value={budgetValue}
                    onChange={(e) => setBudgetValue(e.target.value)}
                    onKeyDown={(e) => e.key === "Escape" && setBudgetValue(null)}
                    className="w-full bg-transparent text-lg font-bold outline-none"
                  />
                </label>
                <button type="button" onClick={() => setBudgetValue(null)} className="h-12 rounded-xl border border-border px-4 text-sm font-semibold hover:bg-secondary">Cancel</button>
                <button type="submit" disabled={savingBudget} className="inline-flex h-12 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-accent-foreground disabled:opacity-60">
                  {savingBudget && <Loader2 className="size-4 animate-spin" />} Save
                </button>
              </form>
            ) : hasBudget ? (
              <>
                <p className={`mt-3 font-serif text-4xl leading-none sm:text-5xl ${totals.overBudget ? "text-destructive" : ""}`}>
                  {formatKes(Math.abs(totals.remaining))}
                </p>
                <p className={`mt-1.5 text-sm font-semibold ${totals.overBudget ? "text-destructive" : "text-muted-foreground"}`}>
                  {totals.overBudget ? `over your ${formatKes(totals.budget)} budget` : `left of ${formatKes(totals.budget)} after everything priced`}
                </p>
              </>
            ) : (
              <>
                <p className="mt-3 font-serif text-4xl leading-none sm:text-5xl">{formatKes(totals.planned)}</p>
                <p className="mt-1.5 text-sm text-muted-foreground">priced so far. Set a budget to track what's left.</p>
              </>
            )}

            {totals.planned > 0 && (
              <>
                <div
                  role="img"
                  aria-label={`Spent ${formatKes(totals.spent)}, still to buy ${formatKes(totals.toBuy)}${hasBudget ? `, budget ${formatKes(totals.budget)}` : ""}`}
                  className="relative mt-5 flex h-3 overflow-hidden rounded-full bg-secondary"
                >
                  <div className="h-full bg-primary transition-all duration-500" style={{ width: `${spentPct}%` }} />
                  <div className={`h-full transition-all duration-500 ${totals.overBudget ? "bg-destructive/70" : "bg-highlight"}`} style={{ width: `${toBuyPct}%` }} />
                  {budgetMark !== null && <span aria-hidden className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${budgetMark}%` }} />}
                </div>
                <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" /> Spent</span>
                  <span className="flex items-center gap-1.5"><span className={`size-2 rounded-full ${totals.overBudget ? "bg-destructive/70" : "bg-highlight"}`} /> To buy</span>
                  {budgetMark !== null && <span className="flex items-center gap-1.5"><span className="h-2.5 w-0.5 bg-foreground" /> Budget line</span>}
                </div>
              </>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3">
            {[
              { label: "Spent", value: formatKes(totals.spent), hint: "Bought & priced" },
              { label: "To buy", value: formatKes(totals.toBuy), hint: "Priced, not bought" },
              { label: "Planned total", value: formatKes(totals.planned), hint: "Spent + to buy" },
              { label: "Items", value: `${done}/${total}`, hint: `${progress}% bought` },
            ].map((s) => (
              <div key={s.label} className="rounded-2xl bg-secondary/60 p-4">
                <dt className="text-xs font-semibold text-muted-foreground">{s.label}</dt>
                <dd className="mt-1 truncate text-lg font-bold">{s.value}</dd>
                <dd className="text-[11px] text-muted-foreground">{s.hint}</dd>
              </div>
            ))}
          </dl>
        </div>

        {(totals.unpricedToBuy > 0 || totals.unpricedBought > 0) && (
          <div className="space-y-1.5 border-t border-border bg-secondary/30 px-5 py-3 text-xs text-muted-foreground sm:px-6">
            {totals.unpricedBought > 0 && (
              <p className="flex items-start gap-2 font-semibold text-warm">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {totals.unpricedBought} bought item{totals.unpricedBought === 1 ? " has" : "s have"} no price, so Spent is lower than what you actually paid. Tap the price to add it.
              </p>
            )}
            {totals.unpricedToBuy > 0 && (
              <p>
                {totals.unpricedToBuy} item{totals.unpricedToBuy === 1 ? "" : "s"} to buy {totals.unpricedToBuy === 1 ? "has" : "have"} no price and {totals.unpricedToBuy === 1 ? "is" : "are"} not counted.
                {totals.estimatedCount > 0 && (
                  <> Market estimate for {totals.estimatedCount} of them: <strong>≈ {formatKes(totals.estimate)}</strong> (a guess, not your real prices).</>
                )}
              </p>
            )}
          </div>
        )}
      </section>

      {/* ADD + AI */}
      <div className="grid gap-3 lg:grid-cols-2">
        <form onSubmit={(e) => void addItem(e)} className="flex gap-2">
          <label htmlFor="add-item" className="sr-only">Add an item</label>
          <input
            id="add-item"
            maxLength={120}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Add an item, e.g. onions"
            className="h-12 min-w-0 flex-1 rounded-xl border border-border bg-card px-4 text-sm outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
          />
          <button type="submit" disabled={adding || !input.trim()} className="inline-flex h-12 items-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-accent-foreground transition hover:opacity-90 disabled:opacity-60">
            {adding ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />} Add
          </button>
        </form>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const t = say.trim();
            if (!t) return;
            setSay("");
            openAssistant({ page: "shopping", prompt: `Add these to my shopping list as clean ingredient names: ${t}` });
          }}
          className="flex gap-2"
        >
          <label htmlFor="shop-ai" className="sr-only">Paste a list for PikaPlan</label>
          <input
            id="shop-ai"
            value={say}
            onChange={(e) => setSay(e.target.value)}
            maxLength={400}
            placeholder="Paste a messy list, PikaPlan tidies it"
            className="h-12 min-w-0 flex-1 rounded-xl border border-border bg-card px-4 text-sm outline-none transition focus:border-accent"
          />
          <button type="submit" disabled={!say.trim()} className="inline-flex h-12 items-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold transition hover:bg-secondary disabled:opacity-50">
            <Sparkles className="size-4" /> Tidy
          </button>
        </form>
      </div>

      {/* FILTERS */}
      {total > 0 && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-10 min-w-0 flex-1 items-center gap-2 rounded-xl border border-border bg-card px-3 sm:max-w-xs">
              <Search className="size-4 text-muted-foreground" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search items" aria-label="Search items" className="w-full bg-transparent text-sm outline-none" />
            </label>
            <div role="group" aria-label="Show" className="flex gap-1 rounded-xl border border-border bg-card p-1">
              {([["all", `All (${total})`], ["pending", `To buy (${total - done})`], ["done", `Bought (${done})`]] as const).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${filter === key ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-secondary"}`}>
                  {label}
                </button>
              ))}
            </div>
            {done > 0 && (
              <button type="button" onClick={() => void clearBought()} disabled={clearing} className="inline-flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-semibold transition hover:bg-secondary disabled:opacity-60">
                {clearing ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Clear bought
              </button>
            )}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
            {CATEGORIES.map((c) => {
              const count = c.key === "all" ? total : items.filter((i) => categoryOf(i.category) === c.key).length;
              if (count === 0 && c.key !== "all") return null;
              return (
                <button key={c.key} type="button" aria-pressed={category === c.key} onClick={() => setCategory(c.key)} className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm transition ${category === c.key ? "bg-accent text-accent-foreground" : "bg-secondary text-muted-foreground hover:text-foreground"}`}>
                  <c.icon className="size-3.5" /> {c.label} <span className="text-xs opacity-70">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ITEMS */}
      {itemsLoading ? (
        <div role="status" className={`${card} flex justify-center py-16`}>
          <Loader2 className="size-6 animate-spin text-accent" />
          <span className="sr-only">Loading items…</span>
        </div>
      ) : total === 0 ? (
        <div className={`${card} flex flex-col items-center gap-2 p-12 text-center`}>
          <ShoppingCart className="size-10 text-muted-foreground/40" />
          <p className="font-serif text-2xl">This list is empty</p>
          <p className="text-sm text-muted-foreground">Add items above, or send them from a recipe or your planner.</p>
        </div>
      ) : filtered.length === 0 ? (
        <p className={`${card} p-10 text-center text-sm text-muted-foreground`}>No items match these filters.</p>
      ) : (
        <div className="flex flex-col gap-5">
          {CATEGORY_ORDER.filter((k) => grouped[k]?.length).map((key) => {
            const info = CATEGORIES.find((c) => c.key === key);
            const group = grouped[key];
            const subtotal = group.reduce((s, i) => s + (lineCents(i) ?? 0), 0);
            return (
              <section key={key} aria-label={info?.label}>
                <div className="mb-2 flex items-center justify-between px-1">
                  <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    {info && <info.icon className="size-3.5" />} {info?.label}
                    <span className="font-normal normal-case">({group.filter((i) => i.checked).length}/{group.length})</span>
                  </h3>
                  {subtotal > 0 && <span className="text-xs font-semibold text-accent">{formatKes(fromCents(subtotal))}</span>}
                </div>
                <ul className={`${card} divide-y divide-border overflow-hidden`}>
                  {group.map((item) => {
                    const busy = pending.has(item.id);
                    const cents = lineCents(item);
                    const est = estimateLine(item);
                    const name = item.ingredient_name;
                    return (
                      <li key={item.id} className={`flex items-start gap-3 px-4 py-3 transition ${item.checked ? "bg-secondary/30" : "hover:bg-secondary/20"}`}>
                        <button
                          type="button"
                          onClick={() => void patchItem(item.id, { checked: !item.checked })}
                          disabled={busy}
                          aria-pressed={item.checked}
                          aria-label={item.checked ? `Mark ${name} as not bought` : `Mark ${name} as bought`}
                          className="mt-0.5 shrink-0 rounded-full disabled:cursor-wait"
                        >
                          {busy ? <Loader2 className="size-6 animate-spin text-accent" /> : item.checked ? <CheckCircle2 className="size-6 text-accent" /> : <Circle className="size-6 text-muted-foreground/50 transition hover:text-accent" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          {isEditing(item.id, "name") ? (
                            editInput(`Rename ${name}`, false, "w-full rounded-lg border border-accent bg-background px-2 py-1 text-sm outline-none")
                          ) : (
                            <button type="button" onClick={() => startEdit(item, "name")} disabled={busy} className="max-w-full text-left">
                              <span className={`block truncate text-sm font-medium ${item.checked ? "text-muted-foreground line-through" : ""}`}>{name}</span>
                            </button>
                          )}
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            {isEditing(item.id, "qty") ? (
                              editInput(`Quantity of ${name}`, true, "w-20 rounded border border-accent bg-background px-1.5 py-0.5 text-xs outline-none")
                            ) : (
                              <button type="button" onClick={() => startEdit(item, "qty")} disabled={busy} className="rounded hover:text-accent">
                                {item.quantity !== null ? `Qty ${item.quantity}${item.unit ? ` ${item.unit}` : ""}` : "Set qty"}
                              </button>
                            )}
                            {item.source === "recipe" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-2 py-0.5 font-medium text-accent">
                                <Sparkles className="size-3" /> Recipe
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 text-right">
                          {isEditing(item.id, "price") ? (
                            editInput(`Price per unit of ${name}`, true, "w-28 rounded-lg border border-accent bg-background px-2 py-1 text-right text-sm font-semibold outline-none")
                          ) : (
                            <button type="button" onClick={() => startEdit(item, "price")} disabled={busy} aria-label={`Set price per unit for ${name}`}>
                              {cents !== null ? (
                                <>
                                  <span className="block text-sm font-bold text-accent">{formatKes(fromCents(cents))}</span>
                                  {(item.quantity ?? 1) !== 1 && (
                                    <span className="block text-[11px] text-muted-foreground">{formatKes(item.actual_price ?? 0)} × {item.quantity}</span>
                                  )}
                                </>
                              ) : (
                                <span className="inline-flex items-center gap-1 rounded-lg border border-dashed border-border px-2 py-1 text-xs text-muted-foreground transition hover:border-accent hover:text-accent">
                                  <Edit3 className="size-3" /> {est ? `≈ KES ${est.est.typical}/${est.est.unit}` : "Set price"}
                                </span>
                              )}
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => void deleteItem(item)}
                          disabled={busy}
                          aria-label={`Remove ${name}`}
                          className="shrink-0 rounded-lg p-2 text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                        >
                          <X className="size-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          <p className="px-1 text-xs text-muted-foreground">Prices are per unit, multiplied by quantity. Tap any name, quantity or price to edit it.</p>
        </div>
      )}

      {modal}
    </div>
  );
}

// ============ CREATE LIST MODAL ============
function CreateListModal({
  preset,
  onClose,
  onCreated,
}: {
  preset: { name: string; period: Period };
  onClose: () => void;
  onCreated: (list: ShoppingList) => void;
}) {
  useEscape(onClose);
  const today = localDateStr();
  const [name, setName] = useState(preset.name);
  const [period, setPeriod] = useState<Period>(preset.period);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState("");
  const [budget, setBudget] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const custom = period === "custom" || period === "event";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError("");
    const trimmed = name.trim().slice(0, 80);
    if (!trimmed) return setError("Give your list a name.");
    const startDate = custom ? start : today;
    if (!startDate) return setError("Pick a start date.");
    const endDate = endFor(period, startDate, custom ? end : "");
    if (endDate && endDate < startDate) return setError("The end date must be on or after the start date.");
    const amount = parseKes(budget, MAX_LIST_BUDGET);
    if (amount === null) return setError("Enter a budget from 0 to 10,000,000, or leave it empty.");

    setSaving(true);
    const res = await apiClient<{ list: ShoppingList }>("/api/shopping-lists", {
      method: "POST",
      body: JSON.stringify({ name: trimmed, period_type: period, start_date: startDate, end_date: endDate, budget: amount }),
    });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    toast.success("Shopping list created");
    onCreated(res.data.list);
  };

  const field = "mt-2 h-11 w-full rounded-xl border border-border bg-background px-4 text-sm outline-none focus:border-accent";

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-foreground/50" onClick={onClose} />
      <form
        onSubmit={(e) => void submit(e)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-list-title"
        className="relative flex max-h-[90dvh] w-full max-w-lg flex-col rounded-t-3xl border border-border bg-card sm:rounded-3xl"
      >
        <div className="flex items-center justify-between border-b border-border p-5">
          <h2 id="new-list-title" className="font-serif text-2xl">New shopping list</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 hover:bg-secondary"><X className="size-5" /></button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <label className="block text-sm font-semibold">
            List name
            <input autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Weekly groceries" className={field} />
          </label>

          <fieldset>
            <legend className="text-sm font-semibold">Period</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={period === p.key}
                  onClick={() => setPeriod(p.key)}
                  className={`flex items-start gap-3 rounded-xl border p-3 text-left transition ${period === p.key ? "border-accent bg-accent/5" : "border-border hover:border-accent/50"}`}
                >
                  <p.icon className="mt-0.5 size-5 shrink-0 text-accent" />
                  <span>
                    <span className="block text-sm font-semibold">{p.label}</span>
                    <span className="block text-xs text-muted-foreground">{p.desc}</span>
                  </span>
                </button>
              ))}
            </div>
          </fieldset>

          {custom && (
            <div className="grid grid-cols-2 gap-3">
              <label className="text-sm font-semibold">
                Start
                <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={field} />
              </label>
              <label className="text-sm font-semibold">
                End (optional)
                <input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} className={field} />
              </label>
            </div>
          )}

          <label className="block text-sm font-semibold">
            Budget (KES), optional
            <input type="number" inputMode="decimal" min={0} step="any" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="e.g. 3000" className={field} />
          </label>

          {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
        </div>

        <div className="flex gap-2 border-t border-border p-5">
          <button type="button" onClick={onClose} className="h-12 flex-1 rounded-xl border border-border font-semibold hover:bg-secondary">Cancel</button>
          <button type="submit" disabled={saving || !name.trim()} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-accent font-semibold text-accent-foreground hover:opacity-90 disabled:opacity-60">
            {saving && <Loader2 className="size-4 animate-spin" />} Create list
          </button>
        </div>
      </form>
    </div>
  );
}