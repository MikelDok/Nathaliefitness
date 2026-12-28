"use client";

import { ingredientMacros, isFood, ingredientText, type Ingredient } from "@/lib/ingredients";
import { fmtNum } from "@/lib/progress";

/** Cifras en una fila: [etiqueta, valor]. Las calorías, destacadas. */
export function Figures({ cells }: { cells: [string, string][] }) {
  return (
    <dl className="flex justify-between gap-2">
      {cells.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col-reverse text-center">
          <dt className="mt-1 text-[11px] text-muted">{label}</dt>
          <dd className={`figure text-xl ${label === "Calorías" ? "text-accent" : ""}`}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** % del objetivo de kcal del día; sin objetivo, nada. */
export const percentOf = (kcal: number, target: number | null) =>
  target ? `${Math.round((kcal / target) * 100)} %` : "";

/** Alimentos de una comida o receta: tocar uno abre su ficha. */
export default function FoodRows({ ingredients, target = null, active, onOpen }: {
  ingredients: Ingredient[];
  /** objetivo de kcal del día, para el % */
  target?: number | null;
  /** posición del que está abierto */
  active?: number;
  onOpen: (index: number) => void;
}) {
  return (
    <ul className="divide-y divide-line">
      {ingredients.map((i, idx) => {
        if (!isFood(i)) return <li key={idx} className="py-2.5 text-sm text-muted">{ingredientText(i)}</li>;
        const { kcal } = ingredientMacros(i);
        return (
          <li key={idx}>
            <button type="button" onClick={() => onOpen(idx)} aria-current={active === idx ? "true" : undefined}
              className="flex w-full items-center gap-3 py-2.5 text-left">
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm ${active === idx ? "text-accent" : ""}`}>{i.name}</span>
                <span className="mt-0.5 block text-xs text-muted">{fmtNum(i.qty)} g · {fmtNum(kcal)} kcal</span>
              </span>
              <span className="shrink-0 text-xs tabular-nums text-muted">{percentOf(kcal, target)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
