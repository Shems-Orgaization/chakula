// lib/nutrition.ts
// Estimated nutrition from recipe ingredients.
// Values per 100 g of the edible part, raw unless the name says cooked, rounded from
// standard food-composition data (USDA FoodData Central). Meat values vary by cut.
// Rule: never guess. Anything we can't recognise or weigh is reported as "not counted".

export interface Nutrients { kcal: number; protein: number; carbs: number; fat: number }
export interface NutritionIngredient { name: string; amount?: string; qty?: number | null; unit?: string }
export interface NutritionEstimate {
  perServing: Nutrients;
  total: Nutrients;
  counted: number; // main ingredients we could weigh
  considered: number; // main ingredients (salt, spices, water excluded)
  missing: string[]; // not counted, so real values are higher
  reliable: boolean; // at least 70% of main ingredients counted
}

interface Food {
  n: [number, number, number, number]; // kcal, protein g, carbs g, fat g per 100 g
  free?: boolean; // negligible (salt, spices, water): counts as 0 whatever the amount
  cup?: number; // grams in 1 cup
  piece?: number;
  bunch?: number;
  clove?: number;
  slice?: number;
  head?: number;
  stalk?: number;
}

const F = (kcal: number, protein: number, carbs: number, fat: number, u: Omit<Food, "n"> = {}): Food => ({
  n: [kcal, protein, carbs, fat],
  ...u,
});
const FREE: Food = { n: [0, 0, 0, 0], free: true };

const maizeFlour = F(362, 8.1, 76.9, 3.6, { cup: 130 });
const cookedRice = F(130, 2.7, 28.2, 0.3, { cup: 160 });
const sukuma = F(32, 3.0, 5.4, 0.6, { bunch: 250, cup: 36 }); // collard greens
const ndengu = F(347, 23.9, 62.6, 1.2, { cup: 207 });
const oil = F(884, 0, 0, 100, { cup: 218 });
const pasta = F(371, 13, 74.7, 1.5, { cup: 100 });
const fish = F(96, 20.1, 0, 1.7, { piece: 200 }); // edible part of one fish
const egg = F(143, 12.6, 0.7, 9.5, { piece: 50 });
const beefMince = F(215, 18.6, 0, 15);

const FOODS: Record<string, Food> = {
  // starches & grains
  "maize flour": maizeFlour, unga: maizeFlour,
  "wheat flour": F(364, 10.3, 76.3, 1.0, { cup: 120 }),
  "millet flour": F(382, 10.8, 75.1, 4.2, { cup: 120 }),
  rice: F(365, 7.1, 80, 0.7, { cup: 190 }),
  "basmati rice": F(365, 7.1, 80, 0.7, { cup: 190 }),
  "cooked rice": cookedRice, "leftover rice": cookedRice,
  pasta, spaghetti: pasta, macaroni: pasta,
  oats: F(379, 13.2, 67.7, 6.5, { cup: 80 }),
  bread: F(266, 8.9, 49.4, 3.3, { slice: 28 }),
  chapati: F(299, 11.3, 46.4, 9.2, { piece: 60 }),
  potato: F(77, 2.0, 17.5, 0.1, { piece: 150, cup: 150 }),
  "sweet potato": F(86, 1.6, 20.1, 0.1, { piece: 250 }),
  matoke: F(122, 1.3, 31.9, 0.4, { piece: 100 }),
  cassava: F(160, 1.4, 38.1, 0.3, { piece: 400 }),
  "arrow root": F(112, 1.5, 26.5, 0.2, { piece: 150 }),
  "cooked maize": F(96, 3.4, 21, 1.5, { cup: 150 }),
  "boiled maize": F(96, 3.4, 21, 1.5, { cup: 150 }),
  "dried maize": F(365, 9.4, 74.3, 4.7, { cup: 166 }),
  maize: F(86, 3.3, 19, 1.4, { piece: 90, cup: 150 }),
  // legumes
  beans: F(333, 23.6, 60, 0.8, { cup: 184 }), // dry
  "dried beans": F(333, 23.6, 60, 0.8, { cup: 184 }),
  "cooked beans": F(127, 8.7, 22.8, 0.5, { cup: 177 }),
  "boiled beans": F(127, 8.7, 22.8, 0.5, { cup: 177 }),
  ndengu, "green gram": ndengu,
  lentil: F(352, 24.6, 63.4, 1.1, { cup: 192 }),
  pea: F(81, 5.4, 14.5, 0.4, { cup: 145 }),
  groundnut: F(567, 25.8, 16.1, 49.2, { cup: 146 }),
  "peanut butter": F(588, 25.1, 20, 50.4, { cup: 258 }),
  // vegetables & fruit
  tomato: F(18, 0.9, 3.9, 0.2, { piece: 100, cup: 180 }),
  "tomato paste": F(82, 4.3, 18.9, 0.5, { cup: 262 }),
  onion: F(40, 1.1, 9.3, 0.1, { piece: 100, cup: 160 }),
  "spring onion": F(32, 1.8, 7.3, 0.2, { stalk: 15 }),
  carrot: F(41, 0.9, 9.6, 0.2, { piece: 80, cup: 128 }),
  cabbage: F(25, 1.3, 5.8, 0.1, { cup: 70, head: 900 }),
  "sukuma wiki": sukuma, sukuma,
  kale: F(35, 2.9, 4.4, 1.5, { bunch: 250, cup: 21 }),
  spinach: F(23, 2.9, 3.6, 0.4, { bunch: 250, cup: 30 }),
  terere: F(23, 2.5, 4.0, 0.3, { bunch: 250, cup: 28 }),
  kunde: F(29, 4.1, 4.8, 0.3, { bunch: 250 }),
  "green pepper": F(20, 0.9, 4.6, 0.2, { piece: 120 }),
  garlic: F(149, 6.4, 33.1, 0.5, { clove: 3 }),
  ginger: F(80, 1.8, 17.8, 0.8, { piece: 10 }),
  pumpkin: F(26, 1.0, 6.5, 0.1, { cup: 116 }),
  avocado: F(160, 2.0, 8.5, 14.7, { piece: 150 }),
  banana: F(89, 1.1, 22.8, 0.3, { piece: 118 }),
  mango: F(60, 0.8, 15, 0.4, { piece: 200 }),
  lemon: F(29, 1.1, 9.3, 0.3, { piece: 60 }),
  // protein & dairy
  egg,
  beef: F(180, 19.4, 0, 11.3),
  "beef mince": beefMince, mince: beefMince,
  "beef liver": F(135, 20.4, 3.9, 3.6),
  chicken: F(215, 18.6, 0, 15.1), // with skin
  "chicken breast": F(120, 22.5, 0, 2.6),
  "goat meat": F(109, 20.6, 0, 2.3),
  fish, tilapia: fish,
  milk: F(61, 3.2, 4.8, 3.3, { cup: 244 }),
  "coconut milk": F(197, 2.0, 2.8, 21.3, { cup: 226 }),
  yoghurt: F(61, 3.5, 4.7, 3.3, { cup: 245 }),
  cheese: F(403, 24.9, 1.3, 33.1, { slice: 20, cup: 113 }),
  butter: F(717, 0.9, 0.1, 81.1, { cup: 227 }),
  // fats, sugar, sauces
  oil, "cooking oil": oil, "vegetable oil": oil,
  sugar: F(387, 0, 100, 0, { cup: 200 }),
  "soy sauce": F(53, 8.1, 4.9, 0.6, { cup: 255 }),
  // negligible
  salt: FREE, pepper: FREE, "black pepper": FREE, "pilau masala": FREE, "garam masala": FREE, masala: FREE,
  "curry powder": FREE, turmeric: FREE, "chili powder": FREE, chili: FREE, cumin: FREE, dhania: FREE,
  coriander: FREE, cilantro: FREE, "tea leave": FREE, tea: FREE, water: FREE, "hot water": FREE,
  "baking powder": FREE, yeast: FREE, vinegar: FREE,
};

// ---------- name matching (same approach as ingredient prices) ----------
const singular = (w: string) => {
  if (w.length > 3 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
  if (w.endsWith("oes")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
};
const normalize = (v: string) =>
  v.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean).map(singular).join(" ");

const INDEX = Object.entries(FOODS)
  .map(([key, food]) => ({ norm: normalize(key), food }))
  .sort((a, b) => b.norm.length - a.norm.length); // "cooked rice" before "rice"

function findFood(name: string): Food | null {
  const n = normalize(name);
  if (!n) return null;
  const exact = INDEX.find((e) => e.norm === n);
  if (exact) return exact.food;
  const padded = ` ${n} `;
  return INDEX.find((e) => padded.includes(` ${e.norm} `))?.food ?? null;
}

// ---------- amounts ----------
const FRACTIONS: Record<string, number> = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };
const UNIT_WORDS: Record<string, string> = {
  cup: "cup", cups: "cup", kikombe: "cup", vikombe: "cup", mug: "cup", mugs: "cup",
  tbsp: "tbsp", tablespoon: "tbsp", tablespoons: "tbsp", tsp: "tsp", teaspoon: "tsp", teaspoons: "tsp",
  g: "g", gram: "g", grams: "g", kg: "kg", ml: "ml", l: "l", litre: "l", liter: "l", litres: "l", liters: "l",
  bunch: "bunch", bunches: "bunch", clove: "clove", cloves: "clove", slice: "slice", slices: "slice",
  head: "head", heads: "head", stalk: "stalk", stalks: "stalk",
  piece: "piece", pieces: "piece", pc: "piece", pcs: "piece", medium: "piece", large: "piece", small: "piece",
};

/** "2 vikombe" → 2 cup, "1 1/2 cups" → 1.5 cup, "300g" → 300 g, "3" → 3 piece. Unknown → null. */
function parseAmount(raw: string): { qty: number; unit: string } | null {
  const s = raw.trim().toLowerCase();
  let qty: number;
  let rest: string;
  const mixed = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)\s*(.*)$/);
  const simple = s.match(/^(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+)?|[½¼¾⅓⅔])\s*(.*)$/);
  if (mixed) {
    qty = Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
    rest = mixed[4];
  } else if (simple) {
    const num = simple[1];
    if (num in FRACTIONS) qty = FRACTIONS[num];
    else if (num.includes("/")) {
      const [a, b] = num.split("/").map((x) => Number(x.trim()));
      qty = b ? a / b : NaN;
    } else qty = Number(num.replace(",", "."));
    rest = simple[2];
  } else return null;
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const word = rest.match(/^[a-z]+/)?.[0] ?? "";
  if (!word) return { qty, unit: "piece" };
  const unit = UNIT_WORDS[word];
  return unit ? { qty, unit } : null;
}

function grams(food: Food, unit: string, qty: number): number | null {
  switch (unit) {
    case "g": return qty;
    case "kg": return qty * 1000;
    case "ml": return qty; // 1 ml ≈ 1 g
    case "l": return qty * 1000;
    case "cup": return food.cup ? qty * food.cup : null;
    case "tbsp": return food.cup ? (qty * food.cup) / 16 : null;
    case "tsp": return food.cup ? (qty * food.cup) / 48 : null;
    case "piece": return food.piece ? qty * food.piece : null;
    case "bunch": return food.bunch ? qty * food.bunch : null;
    case "clove": return food.clove ? qty * food.clove : null;
    case "slice": return food.slice ? qty * food.slice : null;
    case "head": return food.head ? qty * food.head : null;
    case "stalk": return food.stalk ? qty * food.stalk : null;
    case "pinch":
    case "to_taste": return 0;
    default: return null;
  }
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function estimateNutrition(ingredients: NutritionIngredient[], servings: number): NutritionEstimate {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  let counted = 0;
  let considered = 0;
  const missing: string[] = [];

  for (const ing of ingredients) {
    const food = findFood(ing.name);
    if (food?.free) continue;
    considered += 1;
    if (!food) {
      missing.push(ing.name);
      continue;
    }
    const amount =
      typeof ing.qty === "number" && Number.isFinite(ing.qty) && ing.qty >= 0 && ing.unit
        ? { qty: ing.qty, unit: ing.unit.toLowerCase() }
        : parseAmount(ing.amount ?? "");
    const g = amount ? grams(food, amount.unit, amount.qty) : null;
    if (g === null) {
      missing.push(ing.name);
      continue;
    }
    counted += 1;
    const f = g / 100;
    t.kcal += food.n[0] * f;
    t.protein += food.n[1] * f;
    t.carbs += food.n[2] * f;
    t.fat += food.n[3] * f;
  }

  const s = Math.max(1, servings);
  const total = { kcal: Math.round(t.kcal), protein: round1(t.protein), carbs: round1(t.carbs), fat: round1(t.fat) };
  return {
    total,
    perServing: { kcal: Math.round(t.kcal / s), protein: round1(t.protein / s), carbs: round1(t.carbs / s), fat: round1(t.fat / s) },
    counted,
    considered,
    missing,
    reliable: considered > 0 && counted / considered >= 0.7,
  };
}