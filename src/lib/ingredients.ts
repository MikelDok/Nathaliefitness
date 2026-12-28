// Ingredientes de comidas y recetas (jsonb `ingredients`). Dos formatos:
//  · texto, una línea ("200 g lentejas"): las comidas escritas a mano o
//    importadas, con sus macros puestos a mano;
//  · alimento de la base (0025) en gramos, con una COPIA de sus valores por
//    100 g: la dieta no cambia si luego se edita o se borra el alimento, y los
//    totales del plato se calculan de sus ingredientes.
// La clienta solo ve el nombre y los gramos (`ingredientText`).

import { macrosFor, foodTitle, type Food, type Macros, type SavedFood } from "@/lib/foods";
import { nameFromIngredients } from "@/lib/importPlan";
import { round1 } from "@/lib/numbers";
import { isFood, type FoodIngredient, type Ingredient } from "@/lib/ingredientText";

export * from "@/lib/ingredientText";

type List = Ingredient[] | null | undefined;

/** ¿Se calculan sus macros a partir de los alimentos? Si no, van puestos a mano. */
export const isFoodDish = (list: List): boolean => !!list?.some(isFood);

export function toIngredient(food: SavedFood, grams: number): FoodIngredient {
  return {
    name: foodTitle(food), qty: round1(grams), unit: "g", food_id: food.id,
    kcal100: Number(food.kcal), protein100: Number(food.protein_g), fat100: Number(food.fat_g), carbs100: Number(food.carbs_g),
  };
}

/** El ingrediente como alimento, para abrirlo en su ficha (con los valores copiados, sin fuente). */
export const ingredientFood = (i: FoodIngredient): Omit<Food, "source"> => ({
  id: i.food_id, coach_id: null, source_ref: null, name: i.name, brand: null,
  kcal: i.kcal100, protein_g: i.protein100, fat_g: i.fat100, carbs_g: i.carbs100,
});

export const ingredientMacros = (i: FoodIngredient): Macros => macrosFor(ingredientFood(i), i.qty);

/** Suma de los alimentos: lo que se ve en cada fila, así el total siempre cuadra con ellas. */
export function dishTotals(list: List): Macros {
  const t: Macros = { kcal: 0, protein_g: 0, fat_g: 0, carbs_g: 0 };
  for (const i of list ?? []) {
    if (!isFood(i)) continue;
    const m = ingredientMacros(i);
    for (const k of Object.keys(t) as (keyof Macros)[]) t[k] = round1(t[k] + m[k]);
  }
  return t;
}

/** Una ración: los gramos de la receta entera repartidos. Los textos no se tocan. */
export const perServing = (list: Ingredient[], servings: number): Ingredient[] =>
  list.map((i) => (isFood(i) ? { ...i, qty: Math.max(0.1, round1(i.qty / servings)) } : i));

/**
 * Nombre propuesto por los alimentos, como en el importador. De los nombres
 * de la base se quita lo que va tras la coma o entre paréntesis:
 * "Arroz blanco, cocido" → "arroz blanco".
 */
export function proposedName(list: Ingredient[]): string {
  return nameFromIngredients(list.filter(isFood).map((i) => {
    const short = i.name.replace(/\s*\([^)]*\)/g, "").split(",")[0].trim() || i.name;
    return short.charAt(0).toLowerCase() + short.slice(1);
  })) || "Comida";
}

/** Nombre tras cambiar los alimentos: se actualiza solo mientras siga siendo el propuesto. */
export const renamed = (name: string, before: Ingredient[], after: Ingredient[]): string =>
  name === proposedName(before) && after.some(isFood) ? proposedName(after) : name;
