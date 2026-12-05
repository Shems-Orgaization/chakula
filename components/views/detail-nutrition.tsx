// components/views/detail-nutrition.tsx
"use client";

import { useMemo } from "react";
import { Flame, Info, Sparkles } from "lucide-react";
import type { Recipe } from "@/lib/recipes";
import { estimateNutrition } from "@/lib/nutrition";
import { useAssistant } from "@/components/assistant-provider";

export function DetailNutrition({ recipe }: { recipe: Recipe }) {
  const { openAssistant } = useAssistant();
  const est = useMemo(
    () => estimateNutrition(recipe.ingredients, recipe.servings),
    [recipe.ingredients, recipe.servings],
  );
  const n = est.perServing;
  const atLeast = est.missing.length > 0 ? "≥ " : "";
  const parts = [
    { label: "Protein", grams: n.protein, kcal: n.protein * 4, color: "bg-primary" },
    { label: "Carbs", grams: n.carbs, kcal: n.carbs * 4, color: "bg-highlight" },
    { label: "Fat", grams: n.fat, kcal: n.fat * 9, color: "bg-warm" },
  ];
  const macroKcal = parts.reduce((s, p) => s + p.kcal, 0);

  return (
    <section aria-labelledby="nutrition-title" className="rounded-3xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 id="nutrition-title" className="font-serif text-2xl">Nutrition</h2>
        <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">Estimate</span>
      </div>

      {!est.reliable ? (
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          We can&apos;t estimate this recipe reliably yet
          {est.missing.length > 0 ? `. We don't have enough data for: ${est.missing.join(", ")}.` : "."}
        </p>
      ) : (
        <>
          <div className="mt-4 flex items-end gap-2">
            <Flame className="mb-1 size-5 text-warm" aria-hidden />
            <p className="font-serif text-4xl leading-none">{atLeast}{n.kcal.toLocaleString("en-KE")}</p>
            <p className="mb-0.5 text-sm text-muted-foreground">kcal per serving</p>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            About {Math.round(n.kcal / 20)}% of a 2,000 kcal day. Needs differ from person to person.
          </p>

          {macroKcal > 0 && (
            <div
              role="img"
              aria-label={`Calories from protein ${Math.round((parts[0].kcal / macroKcal) * 100)}%, carbs ${Math.round((parts[1].kcal / macroKcal) * 100)}%, fat ${Math.round((parts[2].kcal / macroKcal) * 100)}%`}
              className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-secondary"
            >
              {parts.map((p) => (
                <div key={p.label} className={p.color} style={{ width: `${(p.kcal / macroKcal) * 100}%` }} />
              ))}
            </div>
          )}

          <dl className="mt-3 grid grid-cols-3 gap-2">
            {parts.map((p) => (
              <div key={p.label} className="rounded-2xl bg-secondary/60 p-3">
                <dt className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                  <span className={`size-2 rounded-full ${p.color}`} /> {p.label}
                </dt>
                <dd className="mt-1 text-sm font-bold">{atLeast}{p.grams} g</dd>
              </div>
            ))}
          </dl>

          {est.missing.length > 0 && (
            <p className="mt-3 text-xs text-muted-foreground">
              Not counted: {est.missing.join(", ")}. Real values are higher.
            </p>
          )}

          <button
            type="button"
            onClick={() =>
              openAssistant({
                page: "detail",
                prompt: "Make a lighter version of this recipe with fewer calories, still cheap and Kenyan. Save it as my version.",
              })
            }
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:underline"
          >
            <Sparkles className="size-4" /> Make a lighter version
          </button>
        </>
      )}

      <p className="mt-3 flex gap-1.5 text-[11px] leading-4 text-muted-foreground">
        <Info className="mt-0.5 size-3 shrink-0" aria-hidden />
        Based on {est.counted} of {est.considered} main ingredients and standard food data. Real values depend on portions,
        brands and cooking. Not medical advice. For a medical diet, ask a doctor or dietitian.
      </p>
    </section>
  );
}