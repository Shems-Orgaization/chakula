// components/assistant-provider.tsx
"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { apiClient } from "@/lib/api-client";
import { localDateStr } from "@/lib/dates";
import { MESSAGES } from "@/lib/messages";
import { addToShoppingList } from "@/lib/shopping-actions";
import { createClient as createSupabaseClient } from "@/lib/supabase/client";
import type { Recipe } from "@/lib/recipes";
import type { View } from "@/lib/types";
import {
  UUID_RE,
  type AssistantAction,
  type AssistantContext,
  type AssistantPage,
  type AssistantResponse,
  type ChatMessage,
  type ChatSummary,
  type FilterHandler,
  type StoredMessage,
} from "@/lib/assistant-types";
import { AssistantPanel } from "./assistant-panel";

const notifyDataChanged = () => window.dispatchEvent(new Event("PikaPlan:data-changed"));

// The open chat survives page changes (each route remounts this provider) until the tab closes.
const CHAT_KEY = "pikaplan-chat-id";
const readChatId = () => {
  try {
    const v = sessionStorage.getItem(CHAT_KEY);
    return v && UUID_RE.test(v) ? v : null;
  } catch {
    return null;
  }
};
const writeChatId = (id: string | null) => {
  try {
    if (id) sessionStorage.setItem(CHAT_KEY, id);
    else sessionStorage.removeItem(CHAT_KEY);
  } catch {
    // Storage blocked: the chat is still saved on the server and listed in History.
  }
};

type DoneState = "applied" | "undone";
type OpenArgs = { page?: AssistantPage; prompt?: string; context?: AssistantContext };
type Ctx = { openAssistant: (args?: OpenArgs) => void; registerFilters: (fn: FilterHandler | null) => void };
const AssistantCtx = createContext<Ctx | null>(null);

export function useAssistant(): Ctx {
  const c = useContext(AssistantCtx);
  if (!c) throw new Error("useAssistant must be used inside AssistantProvider");
  return c;
}

type Props = {
  children: ReactNode;
  view: View;
  selectedId?: string;
  catalog: Recipe[];
  budget: number;
  pantry: string[];
  favorites: string[];
  shopping: string[];
  history: string[];
  onOpenRecipe: (r: Recipe) => void;
  onSetFavorite: (id: string, on: boolean) => void;
  onSetBudget: (n: number) => void;
  onShoppingAdded: (names: string[]) => void;
  onPlansChanged: () => void;
  onPantryChange: (add: string[], remove: string[]) => void;
};

const PAGE_BY_VIEW: Partial<Record<View, AssistantPage>> = {
  home: "dashboard",
  browse: "explore",
  detail: "detail",
  pantry: "pantry",
  planner: "planner",
  shopping: "shopping",
  surprise: "surprise",
  meals: "meals",
};
const pageOf = (v: View): AssistantPage => PAGE_BY_VIEW[v] ?? "other";

export function AssistantProvider({
  children,
  view,
  selectedId,
  catalog,
  budget,
  pantry,
  favorites,
  shopping,
  history,
  onOpenRecipe,
  onSetFavorite,
  onSetBudget,
  onShoppingAdded,
  onPlansChanged,
  onPantryChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const [override, setOverride] = useState<{ view: View; page: AssistantPage; extra: AssistantContext } | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState<Record<string, DoneState>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [chatId, setChatId] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [chatsLoading, setChatsLoading] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);
  const [deletingChatId, setDeletingChatId] = useState<string | null>(null);

  const messagesRef = useRef<ChatMessage[]>([]);
  const chatIdRef = useRef<string | null | undefined>(undefined); // undefined = not read from storage yet
  const busy = useRef(false);
  const seq = useRef(0);
  const undos = useRef(new Map<string, () => void>());
  const applying = useRef(new Set<string>());
  const filtersFn = useRef<FilterHandler | null>(null);
  const registerFilters = useCallback((fn: FilterHandler | null) => {
    filtersFn.current = fn;
  }, []);

  const ov = override && override.view === view ? override : null;
  const page = ov?.page ?? pageOf(view);

  const uid = () => `local-${++seq.current}`;
  const commit = (next: ChatMessage[]) => {
    messagesRef.current = next.slice(-200);
    setMessages(messagesRef.current);
  };
  const setChat = (id: string | null) => {
    chatIdRef.current = id;
    setChatId(id);
    writeChatId(id);
  };
  const resetChat = () => {
    undos.current.clear();
    commit([]);
    setDone({});
    setChat(null);
  };

  const ctxFor = (pg: AssistantPage, extra?: AssistantContext): AssistantContext => ({
    budget,
    pantry: pantry.slice(0, 40),
    shopping: shopping.slice(0, 40),
    favorites: favorites.slice(0, 15),
    recent: history.slice(0, 10),
    date: localDateStr(),
    recipeId: pg === "detail" ? selectedId : undefined,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    ...extra,
  });

  // ---------- CHATS ----------
  async function loadChat(id: string) {
    if (busy.current) return;
    setChatLoading(true);
    const res = await apiClient<{ messages: StoredMessage[] }>(`/api/assistant/chats?id=${id}`);
    setChatLoading(false);
    if (!res.ok) {
      if (res.status === 404) resetChat();
      else toast.error(res.error);
      return;
    }
    const nextDone: Record<string, DoneState> = {};
    const loaded: ChatMessage[] = res.data.messages.map((m) => {
      for (const [i, s] of Object.entries(m.applied ?? {})) {
        if (s === "applied" || s === "undone") nextDone[`${m.id}:${i}`] = s;
      }
      return {
        id: m.id,
        role: m.role,
        text: m.text,
        recipes: m.recipes?.length ? m.recipes : undefined,
        actions: m.actions?.length ? m.actions : undefined,
      };
    });
    undos.current.clear();
    commit(loaded);
    setDone(nextDone);
    setChat(id);
  }

  async function loadChats() {
    setChatsLoading(true);
    const res = await apiClient<{ chats: ChatSummary[] }>("/api/assistant/chats");
    setChatsLoading(false);
    if (res.ok) setChats(res.data.chats ?? []);
    else toast.error(res.error);
  }

  async function deleteChat(id: string) {
    if (deletingChatId) return;
    setDeletingChatId(id);
    const res = await apiClient(`/api/assistant/chats?id=${id}`, { method: "DELETE" });
    setDeletingChatId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    setChats((c) => c.filter((x) => x.id !== id));
    if (chatIdRef.current === id) resetChat();
    toast.success("Chat deleted");
  }

  function newChat() {
    if (busy.current) return;
    resetChat();
  }

  // Remembers Apply/Undo on the saved message, so a reload never offers Apply twice.
  function persistDone(key: string, state: DoneState) {
    const cut = key.lastIndexOf(":");
    const messageId = key.slice(0, cut);
    const index = Number(key.slice(cut + 1));
    if (!UUID_RE.test(messageId) || !Number.isInteger(index)) return;
    void apiClient("/api/assistant/chats", {
      method: "PATCH",
      body: JSON.stringify({ message_id: messageId, action_index: index, state }),
    }).then((r) => {
      if (!r.ok) toast.error("Done, but we couldn't save that in this chat.");
    });
  }

  // ---------- SEND ----------
  async function send(text: string, pg: AssistantPage, ctx: AssistantContext) {
    const msg = text.trim().slice(0, 1000);
    if (!msg || busy.current) return;
    busy.current = true;
    setLoading(true);
    const historyForModel = messagesRef.current
      .filter((m) => !m.error)
      .slice(-4)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 300) }));
    commit([...messagesRef.current, { id: uid(), role: "user", text: msg }]);

    const res = await apiClient<AssistantResponse>("/api/assistant", {
      method: "POST",
      body: JSON.stringify({ message: msg, page: pg, context: ctx, history: historyForModel, chat_id: chatIdRef.current ?? null }),
    });

    if (res.ok) {
      if (res.data.chatId) setChat(res.data.chatId);
      else toast.error("This chat couldn't be saved.");
      commit([
        ...messagesRef.current,
        {
          id: res.data.messageId ?? uid(),
          role: "assistant",
          text: res.data.reply,
          recipes: res.data.recipes,
          actions: res.data.actions,
        },
      ]);
    } else {
      const errText =
        res.status === 429
          ? res.code === "cooldown"
            ? "Please wait a few seconds, then ask again."
            : "The assistant is resting. Try again later."
          : res.error;
      commit([...messagesRef.current, { id: uid(), role: "assistant", text: errText, error: true }]);
    }
    busy.current = false;
    setLoading(false);
  }

  function openAssistant(args: OpenArgs = {}) {
    const pg = args.page ?? pageOf(view);
    setOverride({ view, page: pg, extra: args.context ?? {} });
    setOpen(true);
    if (chatIdRef.current === undefined) chatIdRef.current = readChatId();

    if (args.prompt) {
      // A page button asks something specific: start a fresh chat so topics don't mix.
      if (!busy.current) resetChat();
      void send(args.prompt, pg, ctxFor(pg, args.context));
      return;
    }
    const stored = chatIdRef.current;
    if (messagesRef.current.length === 0 && stored) {
      setChatId(stored);
      void loadChat(stored);
    }
  }

  async function openRecipe(id: string) {
    setOpen(false);
    const hit = catalog.find((r) => r.id === id);
    if (hit) return onOpenRecipe(hit);
    const res = await apiClient<Recipe>(`/api/recipes/${id}`);
    if (res.ok) onOpenRecipe(res.data);
    else toast.error(res.error);
  }

  // ---------- APPLY / UNDO ----------
  async function apply(key: string, a: AssistantAction) {
    if (done[key] === "applied" || applying.current.has(key)) return;
    applying.current.add(key);
    setPending((p) => ({ ...p, [key]: true }));
    try {
      if (a.type === "set_budget") {
        const prev = budget;
        onSetBudget(a.amount);
        undos.current.set(key, () => onSetBudget(prev));
        toast.success(`Daily budget set to KES ${a.amount.toLocaleString("en-KE")}`);
      } else if (a.type === "save_favorite") {
        const was = favorites.includes(a.recipeId);
        onSetFavorite(a.recipeId, true);
        if (!was) undos.current.set(key, () => onSetFavorite(a.recipeId, false));
        toast.success("Saved to favourites");
      } else if (a.type === "set_filters") {
        const fn = filtersFn.current;
        if (!fn) {
          toast.error("Open Explore to apply filters.");
          return;
        }
        undos.current.set(key, fn(a.filters));
        setOpen(false);
        toast.success("Filters applied", { action: { label: "Undo", onClick: () => undo(key) } });
      } else if (a.type === "create_recipe" || a.type === "my_version") {
        const d = a.draft;
        const res = await apiClient<{ recipe: { id: string } }>("/api/user-recipes", {
          method: "POST",
          body: JSON.stringify({
            name: d.name,
            description: d.description,
            category: d.category,
            meal_type: d.mealType,
            total_time_minutes: d.totalTime,
            servings: d.servings,
            cost_min_kes: d.cost.min,
            cost_max_kes: d.cost.max,
            ingredients: d.ingredients,
            instructions: d.instructions,
            tags: a.type === "my_version" ? ["AI-made", "My version"] : ["AI-made"],
          }),
        });
        if (!res.ok) {
          toast.error(res.error);
          return;
        }
        const id = res.data.recipe.id;
        undos.current.set(key, () => {
          void apiClient(`/api/user-recipes?id=${id}`, { method: "DELETE" }).then(notifyDataChanged);
        });
        toast.success("Saved to My recipes");
        notifyDataChanged();
      } else if (a.type === "suggest_correction") {
        const sb = createSupabaseClient();
        const { data } = await sb.auth.getUser();
        if (!data.user) {
          toast.error("Please log in again.");
          return;
        }
        const { error } = await sb
          .from("recipe_corrections")
          .insert({ recipe_id: a.recipeId, user_id: data.user.id, note: a.note });
        if (error) {
          toast.error("Could not send your note.");
          return;
        }
        toast.success("Thanks, we will review it");
      } else if (a.type === "plan_meals") {
        const dates = a.items.map((i) => i.date).sort();
        const cur = await apiClient<{
          plans: { plan_date: string; meal_type: string; recipe_id: string; servings: number }[];
        }>(`/api/plans?start=${dates[0]}&end=${dates[dates.length - 1]}`);
        if (!cur.ok) {
          toast.error(cur.error);
          return;
        }
        const before = new Map(cur.data.plans.map((p) => [`${p.plan_date}|${p.meal_type}`, p]));
        const restore = async (list: typeof a.items) => {
          for (const i of list) {
            const prev = before.get(`${i.date}|${i.slot}`);
            if (prev)
              await apiClient("/api/plans", {
                method: "POST",
                body: JSON.stringify({
                  plan_date: i.date,
                  meal_type: i.slot,
                  recipe_id: prev.recipe_id,
                  servings: prev.servings,
                }),
              });
            else await apiClient(`/api/plans?date=${i.date}&meal_type=${i.slot}`, { method: "DELETE" });
          }
        };
        const saved: typeof a.items = [];
        for (const i of a.items) {
          const r = await apiClient("/api/plans", {
            method: "POST",
            body: JSON.stringify({ plan_date: i.date, meal_type: i.slot, recipe_id: i.recipeId }),
          });
          if (!r.ok) {
            toast.error(r.error);
            await restore(saved);
            onPlansChanged();
            return;
          }
          saved.push(i);
        }
        undos.current.set(key, () => {
          void restore(saved).then(onPlansChanged);
        });
        onPlansChanged();
        toast.success(`Planned ${saved.length} meal${saved.length === 1 ? "" : "s"}`);
      } else if (a.type === "add_to_shopping") {
        const r = await addToShoppingList(a.names);
        if (!r.ok) {
          toast.error(r.error);
          return;
        }
        onShoppingAdded(a.names);
        toast.success(
          r.added > 0 ? `Added ${r.added} item${r.added === 1 ? "" : "s"} to shopping` : "Already on your shopping list",
        );
      } else if (a.type === "update_pantry") {
        const have = new Set(pantry.map((p) => p.toLowerCase()));
        const add = a.add.filter((n) => !have.has(n.toLowerCase()));
        const remove = pantry.filter((p) => a.remove.some((r) => r.toLowerCase() === p.toLowerCase()));
        if (!add.length && !remove.length) {
          toast("Your pantry already matches.");
          return;
        }
        onPantryChange(add, remove);
        undos.current.set(key, () => onPantryChange(remove, add));
        toast.success("Pantry updated");
      } else if (a.type === "create_collection") {
        const created = await apiClient<{ collection: { id: string } }>("/api/collections", {
          method: "POST",
          body: JSON.stringify({ name: a.name, description: a.description, icon: a.icon, color: a.color }),
        });
        if (!created.ok) {
          toast.error(created.error);
          return;
        }
        const cid = created.data.collection.id;
        let added = 0;
        for (const r of a.recipes) {
          const res = await apiClient("/api/collections/items", {
            method: "POST",
            body: JSON.stringify({ recipe_id: r.id, collection_ids: [cid] }),
          });
          if (res.ok) added += 1;
        }
        if (added === 0) {
          await apiClient(`/api/collections?id=${cid}`, { method: "DELETE" });
          toast.error("Could not add recipes to the collection.");
          return;
        }
        undos.current.set(key, () => {
          void apiClient(`/api/collections?id=${cid}`, { method: "DELETE" }).then(notifyDataChanged);
        });
        notifyDataChanged();
        toast.success(`Collection created with ${added} recipe${added === 1 ? "" : "s"}`);
      }
      setDone((d) => ({ ...d, [key]: "applied" }));
      persistDone(key, "applied");
    } catch {
      toast.error(MESSAGES.network.generic);
    } finally {
      applying.current.delete(key);
      setPending((p) => {
        const next = { ...p };
        delete next[key];
        return next;
      });
    }
  }

  function undo(key: string) {
    undos.current.get(key)?.();
    undos.current.delete(key);
    setDone((d) => ({ ...d, [key]: "undone" }));
    persistDone(key, "undone");
  }

  return (
    <AssistantCtx.Provider value={{ openAssistant, registerFilters }}>
      {children}
      {open && (
        <AssistantPanel
          page={page}
          messages={messages}
          loading={loading}
          budget={budget}
          done={done}
          pending={pending}
          canUndo={(k: string) => undos.current.has(k)}
          chatId={chatId}
          chats={chats}
          chatsLoading={chatsLoading}
          chatLoading={chatLoading}
          deletingChatId={deletingChatId}
          onNewChat={newChat}
          onLoadChats={() => void loadChats()}
          onPickChat={(id: string) => void loadChat(id)}
          onDeleteChat={(id: string) => void deleteChat(id)}
          onClose={() => setOpen(false)}
          onSend={(t: string) => void send(t, page, ctxFor(page, ov?.extra))}
          onOpenRecipe={(id: string) => void openRecipe(id)}
          onApply={(k: string, a: AssistantAction) => void apply(k, a)}
          onUndo={undo}
        />
      )}
    </AssistantCtx.Provider>
  );
}