// components/views/meals.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Heart, ChefHat, PenSquare, Library, Search, Star,
  Clock3, Plus, Loader2, TrendingUp, Edit3, Trash2, X, Check, Sparkles
} from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { Recipe } from "@/lib/recipes";
import { formatCost } from "@/lib/recommendations";
import { RecipeImage } from "@/components/recipe-image";
import { Collections } from "./collections";
import { UserRecipeForm } from "@/components/user-recipe-form";
import { apiClient } from "@/lib/api-client";
import { useAssistant } from "@/components/assistant-provider";

interface MealsProps {
  catalog: Recipe[];
  loved: Recipe[];
  history: string[];
  open: (recipe: Recipe) => void;
  images?: Record<string, string>;
}

interface CookingLogEntry {
  id: string;
  recipe_id: string | null;
  user_recipe_id: string | null;
  recipe_name: string;
  cooked_at: string;
  rating: number | null;
  notes: string | null;
  photo_url: string | null;
}

interface CookStats {
  [key: string]: {
    count: number;
    lastCooked: string;
    avgRating: number | null;
  };
}

interface UserRecipe {
  id: string;
  name: string;
  description: string;
  category: string;
  meal_type: string;
  difficulty: string;
  total_time_minutes: number;
  servings: number;
  cost_min_kes: number;
  cost_max_kes: number;
  ingredients: { name: string; amount: string }[];
  instructions: string[];
  image_url: string | null;
  tags: string[];
  dietary_tags: string[];
}

type Tab = "favorites" | "cooked" | "mine" | "collections";

const timeAgo = (dateStr: string): string => {
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 4) return `${weeks}w ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
};

const toRecipe = (r: UserRecipe): Recipe => ({
  id: r.id,
  name: r.name,
  description: r.description,
  category: r.category,
  mealType: (["Breakfast", "Lunch", "Dinner", "Snack"].includes(r.meal_type) ? r.meal_type : "Dinner") as Recipe["mealType"],
  ingredients: r.ingredients,
  instructions: r.instructions,
  prepTime: Math.max(5, r.total_time_minutes - 10),
  cookTime: r.total_time_minutes,
  totalTime: r.total_time_minutes,
  servings: r.servings,
  difficulty: r.difficulty === "medium" ? "Medium" : "Easy",
  estimatedCost: { min: r.cost_min_kes, max: r.cost_max_kes },
  equipment: ["Sufuria", "Wooden spoon"],
  image: r.image_url,
  tags: r.tags ?? [],
  dietaryInfo: r.dietary_tags ?? [],
  popularity: 0,
});

export function Meals({ catalog, loved, history, open, images = {} }: MealsProps) {
  const router = useRouter();
  const { openAssistant } = useAssistant();
  const [activeTab, setActiveTab] = useState<Tab>("favorites");
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"recent" | "most-cooked" | "top-rated" | "name">("recent");
  const [cookingLog, setCookingLog] = useState<CookingLogEntry[]>([]);
  const [cookStats, setCookStats] = useState<CookStats>({});
  const [userRecipes, setUserRecipes] = useState<UserRecipe[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [collectionsCount, setCollectionsCount] = useState(0);

  const [showRecipeForm, setShowRecipeForm] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<UserRecipe | null>(null);
  const [showLogCookModal, setShowLogCookModal] = useState(false);
  const [logSearch, setLogSearch] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [loggingId, setLoggingId] = useState<string | null>(null);

  const catalogMap = useMemo(() => {
    const map = new Map<string, Recipe>();
    for (const r of catalog) {
      map.set(r.id, r);
      if (r.slug) map.set(r.slug, r);
    }
    return map;
  }, [catalog]);

  const loadData = async () => {
    setLoading(true);
    const [mealsRes, collectionsRes] = await Promise.all([
      apiClient("/api/meals"),
      apiClient("/api/collections"),
    ]);

    if (mealsRes.ok && collectionsRes.ok) {
      setCookingLog(mealsRes.data.cookingLog ?? []);
      setCookStats(mealsRes.data.cookStats ?? {});
      setUserRecipes(mealsRes.data.userRecipes ?? []);
      setFavorites(mealsRes.data.favorites ?? []);
      setCollectionsCount((collectionsRes.data.collections ?? []).length);
    } else {
      toast.error(mealsRes.error || collectionsRes.error || "Failed to load data");
    }
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const refresh = () => void loadData();
    window.addEventListener("PikaPlan:data-changed", refresh);
    return () => window.removeEventListener("PikaPlan:data-changed", refresh);
  }, []);

  useEffect(() => {
    if (catalog.length > 0) setLoading(false);
  }, [catalog.length]);

  const stats = useMemo(() => {
    const totalCooks = cookingLog.length;
    const now = new Date();
    const thisMonth = cookingLog.filter((l) => {
      const d = new Date(l.cooked_at);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    }).length;

    return {
      favoritesCount: favorites.length,
      cookedCount: totalCooks,
      myRecipesCount: userRecipes.length,
      collectionsCount,
      thisMonth,
    };
  }, [favorites, cookingLog, userRecipes, collectionsCount]);

  const favoriteRecipes = useMemo(() => {
    const map = new Map<string, Recipe>();
    for (const r of loved) map.set(r.id, r);
    for (const id of favorites) {
      const r = catalogMap.get(id);
      if (r) map.set(r.id, r);
    }
    return Array.from(map.values());
  }, [loved, favorites, catalogMap]);

  const cookedRecipes = useMemo(() => {
    const unique = new Map<string, { recipe: Recipe; count: number; lastCooked: string; avgRating: number | null }>();
    for (const entry of cookingLog) {
      const key = entry.recipe_id || entry.user_recipe_id;
      if (!key || unique.has(key)) continue;
      if (entry.recipe_id) {
        const r = catalogMap.get(entry.recipe_id);
        if (r) {
          const stat = cookStats[key] || { count: 1, lastCooked: entry.cooked_at, avgRating: null };
          unique.set(key, { recipe: r, ...stat });
        }
      }
    }
    return Array.from(unique.values());
  }, [cookingLog, cookStats, catalogMap]);

  const filteredFavorites = useMemo(() => {
    let list = [...favoriteRecipes];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((r) => r.name.toLowerCase().includes(q));
    }
    if (sortBy === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === "most-cooked")
      list.sort((a, b) => (cookStats[b.id]?.count ?? 0) - (cookStats[a.id]?.count ?? 0));
    else if (sortBy === "top-rated")
      list.sort((a, b) => (cookStats[b.id]?.avgRating ?? 0) - (cookStats[a.id]?.avgRating ?? 0));
    return list;
  }, [favoriteRecipes, search, sortBy, cookStats]);

  const filteredCooked = useMemo(() => {
    let list = [...cookedRecipes];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((c) => c.recipe.name.toLowerCase().includes(q));
    }
    if (sortBy === "most-cooked") list.sort((a, b) => b.count - a.count);
    else if (sortBy === "top-rated") list.sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0));
    else if (sortBy === "name") list.sort((a, b) => a.recipe.name.localeCompare(b.recipe.name));
    else list.sort((a, b) => new Date(b.lastCooked).getTime() - new Date(a.lastCooked).getTime());
    return list;
  }, [cookedRecipes, search, sortBy]);

  const filteredUserRecipes = useMemo(() => {
    let list = [...userRecipes];
    if (search) {
      const q = search.toLowerCase();
      list = list.filter((r) => r.name.toLowerCase().includes(q));
    }
    if (sortBy === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [userRecipes, search, sortBy]);

  const loggableRecipes = useMemo(() => {
    if (!logSearch) return catalog.slice(0, 20);
    const q = logSearch.toLowerCase();
    return catalog.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 20);
  }, [catalog, logSearch]);

  const logCook = async (recipe: Recipe) => {
    if (loggingId) return;
    setLoggingId(recipe.id);

    const res = await apiClient("/api/meals", {
      method: "POST",
      body: JSON.stringify({
        recipe_id: recipe.id,
        recipe_name: recipe.name,
      }),
    });

    if (res.ok) {
      toast.success("Cook logged successfully");
      setShowLogCookModal(false);
      setLogSearch("");
      await loadData();
    } else {
      toast.error(res.error);
    }
    setLoggingId(null);
  };

  const deleteUserRecipe = async (id: string) => {
    if (!confirm("Delete this recipe? This cannot be undone.")) return;
    setDeletingId(id);
    
    const res = await apiClient(`/api/user-recipes?id=${id}`, { method: "DELETE" });
    
    if (res.ok) {
      setUserRecipes((prev) => prev.filter((r) => r.id !== id));
      toast.success("Recipe deleted");
    } else {
      toast.error(res.error);
    }
    setDeletingId(null);
  };

  if (loading && catalog.length === 0) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="size-8 animate-spin text-accent" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {/* HEADER */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Your collection</p>
          <h1 className="section-title mt-3">My meals.</h1>
          <p className="mt-3 text-muted-foreground">
            Your personal cooking journey — favorites, history, and creations.
          </p>
        </div>

        <div className="flex gap-2">
          {activeTab === "mine" && (
            <>
              <button
                type="button"
                onClick={() => openAssistant({ page: "meals", prompt: "Create a recipe draft (create_recipe) for a cheap Kenyan meal I do not have yet, based on my favourites." })}
                className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold transition hover:bg-secondary"
              >
                <Sparkles className="size-4" /> Draft with PikaPlan
              </button>
              <button
                onClick={() => {
                  setEditingRecipe(null);
                  setShowRecipeForm(true);
                }}
                className="flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground transition hover:opacity-90"
              >
                <Plus className="size-4" />
                Add Recipe
              </button>
            </>
          )}
          {activeTab === "cooked" && (
            <button
              onClick={() => setShowLogCookModal(true)}
              className="flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-foreground transition hover:opacity-90"
            >
              <Plus className="size-4" />
              Log a Cook
            </button>
          )}
          {activeTab === "favorites" && (
            <button
              onClick={() => router.push("/explore")}
              className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold transition hover:bg-secondary"
            >
              <Heart className="size-4" />
              Browse meals
            </button>
          )}
        </div>
      </div>

      {/* STATS CARDS */}
      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <button
          onClick={() => setActiveTab("favorites")}
          className="rounded-2xl border border-border bg-card p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md"
        >
          <div className="flex items-center gap-2 text-destructive">
            <Heart className="size-4" />
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Favorites</p>
          </div>
          <p className="mt-2 font-serif text-3xl">{stats.favoritesCount}</p>
        </button>
        <button
          onClick={() => setActiveTab("cooked")}
          className="rounded-2xl border border-border bg-card p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md"
        >
          <div className="flex items-center gap-2 text-highlight">
            <ChefHat className="size-4" />
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Cooked</p>
          </div>
          <p className="mt-2 font-serif text-3xl">{stats.cookedCount}</p>
          {stats.thisMonth > 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              <TrendingUp className="inline size-3" /> {stats.thisMonth} this month
            </p>
          )}
        </button>
        <button
          onClick={() => setActiveTab("mine")}
          className="rounded-2xl border border-border bg-card p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md"
        >
          <div className="flex items-center gap-2 text-accent">
            <PenSquare className="size-4" />
            <p className="text-xs uppercase tracking-wider text-muted-foreground">My Recipes</p>
          </div>
          <p className="mt-2 font-serif text-3xl">{stats.myRecipesCount}</p>
        </button>
        <button
          onClick={() => setActiveTab("collections")}
          className="rounded-2xl border border-border bg-card p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md"
        >
          <div className="flex items-center gap-2 text-primary">
            <Library className="size-4" />
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Collections</p>
          </div>
          <p className="mt-2 font-serif text-3xl">{stats.collectionsCount}</p>
        </button>
      </div>

      {/* TABS */}
      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-border bg-card p-1.5">
        {[
          { key: "favorites" as Tab, label: "Favorites", icon: Heart, count: stats.favoritesCount },
          { key: "cooked" as Tab, label: "Cooked", icon: ChefHat, count: stats.cookedCount },
          { key: "mine" as Tab, label: "My Recipes", icon: PenSquare, count: stats.myRecipesCount },
          { key: "collections" as Tab, label: "Collections", icon: Library, count: stats.collectionsCount },
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                isActive ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-secondary"
              }`}
            >
              <Icon className="size-4" />
              {tab.label}
              <span className={`rounded-full px-1.5 text-xs ${isActive ? "bg-accent-foreground/20" : "bg-secondary"}`}>
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* SEARCH + SORT */}
      {activeTab !== "collections" && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 sm:max-w-md">
            <Search className="size-4 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your meals..."
              className="w-full bg-transparent text-sm outline-none"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="rounded-xl border border-border bg-card px-3 py-2 text-sm outline-none"
          >
            <option value="recent">Recent</option>
            <option value="most-cooked">Most Cooked</option>
            <option value="top-rated">Top Rated</option>
            <option value="name">Name (A-Z)</option>
          </select>
        </div>
      )}

      {/* ============ FAVORITES (UNIFORM GRID) ============ */}
      {activeTab === "favorites" && (
        filteredFavorites.length ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredFavorites.map((r) => {
              const stat = cookStats[r.id];
              return (
                <article
                  key={r.id}
                  className="group relative overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 hover:-translate-y-1 hover:shadow-xl flex flex-col"
                >
                  <div className="relative aspect-[1.4] w-full overflow-hidden">
                    <button onClick={() => open(r)} className="block size-full">
                      <RecipeImage
                        recipe={r}
                        images={images}
                        className="size-full object-cover transition duration-500 group-hover:scale-105"
                        placeholderClassName="!aspect-auto h-full"
                      />
                    </button>
                    
                    <div className="absolute right-3 top-3 rounded-full bg-background/90 p-2 backdrop-blur shadow-sm">
                      <Heart className="size-4 fill-destructive text-destructive" />
                    </div>

                    <div className="absolute left-3 top-3">
                      <span className="rounded-full bg-background/90 px-2.5 py-1 text-xs font-bold uppercase tracking-wider text-foreground backdrop-blur shadow-sm">
                        {r.category}
                      </span>
                    </div>
                  </div>

                  <button onClick={() => open(r)} className="block w-full p-5 text-left flex-1">
                    <p className="eyebrow text-accent">{r.mealType}</p>
                    <h2 className="mt-1 font-serif text-xl leading-tight transition-colors group-hover:text-accent">
                      {r.name}
                    </h2>
                    <p className="mt-2 line-clamp-2 text-sm leading-5 text-muted-foreground">
                      {r.description}
                    </p>
                  </button>

                  <div className="flex items-center justify-between border-t border-border bg-secondary/30 px-5 py-3">
                    <div className="flex items-center gap-3 text-xs font-semibold text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Clock3 className="size-3.5" />
                        {r.totalTime} min
                      </span>
                      <span>{formatCost(r.estimatedCost)}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      {stat?.avgRating && (
                        <span className="flex items-center gap-1 rounded-md bg-highlight/10 px-1.5 py-1 text-xs font-bold text-highlight">
                          <Star className="size-3 fill-current" />
                          {stat.avgRating}
                        </span>
                      )}
                      {stat?.count && stat.count > 1 && (
                        <span className="flex items-center gap-1 rounded-md bg-accent/10 px-1.5 py-1 text-xs font-bold text-accent">
                          <ChefHat className="size-3" />
                          {stat.count}×
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={Heart}
            title="No favorites yet"
            text="Tap the heart ❤️ on any recipe in Explore and it'll show up here."
          />
        )
      )}

      {/* ============ COOKED ============ */}
      {activeTab === "cooked" && (
        filteredCooked.length ? (
          <div className="flex flex-col gap-3">
            {filteredCooked.map(({ recipe, count, lastCooked, avgRating }) => {
              return (
                <button
                  key={recipe.id}
                  onClick={() => open(recipe)}
                  className="group flex items-center gap-4 rounded-2xl border border-border bg-card p-3 text-left transition hover:border-accent/50 hover:shadow-md"
                >
                  <div className="size-20 shrink-0 overflow-hidden rounded-xl">
                    <RecipeImage
                      recipe={recipe}
                      images={images}
                      className="size-full object-cover transition duration-500 group-hover:scale-105"
                      placeholderClassName="!aspect-auto h-full"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-serif text-lg truncate">{recipe.name}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Clock3 className="size-3" />
                        {timeAgo(lastCooked)}
                      </span>
                      <span className="flex items-center gap-1">
                        <ChefHat className="size-3" />
                        Made {count}×
                      </span>
                      {avgRating && (
                        <span className="flex items-center gap-1">
                          <Star className="size-3 fill-highlight text-highlight" />
                          {avgRating}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="rounded-lg bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent">
                    Cook again
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={ChefHat}
            title="Nothing cooked yet"
            text="Open any recipe and tap 'Let's cook' — or use 'Log a Cook' above to add a past meal."
            action={
              <button
                onClick={() => setShowLogCookModal(true)}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground transition hover:opacity-90"
              >
                <Plus className="size-4" />
                Log your first cook
              </button>
            }
          />
        )
      )}

      {/* ============ MY RECIPES ============ */}
      {activeTab === "mine" && (
        filteredUserRecipes.length ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredUserRecipes.map((r) => (
              <div
                key={r.id}
                className="group overflow-hidden rounded-2xl border border-border bg-card transition hover:shadow-lg"
              >
                <div className="relative aspect-[1.2] flex items-center justify-center bg-gradient-to-br from-accent/20 to-accent/5">
                  {r.image_url ? (
                    <img src={r.image_url} alt={r.name} className="size-full object-cover" />
                  ) : (
                    <PenSquare className="size-12 text-accent/40" />
                  )}
                  <div className="absolute right-2 top-2 flex gap-1 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingRecipe(r);
                        setShowRecipeForm(true);
                      }}
                      className="rounded-lg bg-background/90 p-1.5 backdrop-blur transition hover:bg-background"
                      aria-label="Edit"
                    >
                      <Edit3 className="size-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteUserRecipe(r.id);
                      }}
                      disabled={deletingId === r.id}
                      className="rounded-lg bg-background/90 p-1.5 backdrop-blur transition hover:bg-destructive hover:text-white disabled:opacity-50"
                      aria-label="Delete"
                    >
                      {deletingId === r.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="size-3.5" />
                      )}
                    </button>
                  </div>
                </div>
                <div className="p-4">
                  <p className="eyebrow text-accent">{r.category} · {r.meal_type}</p>
                  <h3 className="mt-1 font-serif text-xl">
                    <button type="button" onClick={() => open(toRecipe(r))} className="text-left hover:text-accent">
                      {r.name}
                    </button>
                  </h3>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{r.description}</p>
                  <div className="mt-3 flex gap-3 text-xs font-semibold text-muted-foreground">
                    <span>{r.total_time_minutes} min</span>
                    <span>≈ KES {r.cost_min_kes}–{r.cost_max_kes}</span>
                    <span>{r.difficulty}</span>
                  </div>
                  <button type="button" onClick={() => open(toRecipe(r))} className="mt-3 text-sm font-semibold text-accent hover:underline">
                    Open recipe
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            icon={PenSquare}
            title="No recipes yet"
            text="Create your own recipes and keep them forever."
            action={
              <button
                onClick={() => {
                  setEditingRecipe(null);
                  setShowRecipeForm(true);
                }}
                className="mt-4 inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-accent-foreground transition hover:opacity-90"
              >
                <Plus className="size-4" />
                Create your first recipe
              </button>
            }
          />
        )
      )}

      {/* ============ COLLECTIONS ============ */}
      {activeTab === "collections" && <Collections open={open} images={images} />}

      {/* ============ RECIPE FORM MODAL ============ */}
      {showRecipeForm && (
        <UserRecipeForm
          recipe={editingRecipe}
          onClose={() => {
            setShowRecipeForm(false);
            setEditingRecipe(null);
          }}
          onSaved={async () => {
            setShowRecipeForm(false);
            setEditingRecipe(null);
            await loadData();
          }}
          onDraftWithAi={(idea) => {
            setShowRecipeForm(false);
            setEditingRecipe(null);
            openAssistant({ page: "meals", prompt: `Create a recipe draft (create_recipe) for: ${idea}. Keep it simple, Kenyan and cheap.` });
          }}
        />
      )}

      {/* ============ LOG COOK MODAL ============ */}
      {showLogCookModal && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/50 sm:items-center sm:p-4">
          <div className="w-full max-w-lg rounded-t-3xl border border-border bg-card sm:rounded-3xl" role="dialog" aria-modal="true" aria-labelledby="log-cook-title">
            <div className="flex items-center justify-between border-b border-border p-5">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Add to history</p>
                <h3 id="log-cook-title" className="mt-1 font-serif text-2xl">Log a cook</h3>
              </div>
              <button
                onClick={() => setShowLogCookModal(false)}
                className="rounded-lg p-2 transition hover:bg-secondary"
                aria-label="Close"
              >
                <X className="size-5" />
              </button>
            </div>
            <div className="border-b border-border p-4">
              <div className="flex items-center gap-2 rounded-xl border border-border bg-background px-3 py-2">
                <Search className="size-4 text-muted-foreground" />
                <input
                  autoFocus
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Search recipes you cooked..."
                  className="w-full bg-transparent text-sm outline-none"
                />
              </div>
            </div>
            <div className="max-h-[50vh] overflow-y-auto p-4">
              {loggableRecipes.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  No recipes found
                </p>
              ) : (
                <div className="flex flex-col gap-1">
                  {loggableRecipes.map((r) => {
                    return (
                      <button
                        key={r.id}
                        onClick={() => logCook(r)}
                        disabled={loggingId === r.id}
                        className="flex items-center gap-3 rounded-xl border border-border bg-background p-2.5 text-left transition hover:border-accent hover:bg-accent/5 disabled:opacity-50"
                      >
                        <div className="size-12 shrink-0 overflow-hidden rounded-lg">
                          <RecipeImage
                            recipe={r}
                            images={images}
                            className="size-full object-cover"
                            placeholderClassName="!aspect-auto h-full"
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{r.name}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {r.totalTime} min · {formatCost(r.estimatedCost)}
                          </p>
                        </div>
                        {loggingId === r.id ? (
                          <Loader2 className="size-4 shrink-0 animate-spin text-accent" />
                        ) : (
                          <Check className="size-4 shrink-0 text-accent" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function EmptyState({ icon: Icon, title, text, action }: { icon: any; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-card p-16 text-center">
      <Icon className="size-12 text-muted-foreground/40" />
      <p className="mt-4 font-serif text-2xl">{title}</p>
      <p className="mt-2 max-w-md text-sm text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}