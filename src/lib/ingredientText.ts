// Tipos y texto de los ingredientes: lo único que necesitan las pantallas de
// la clienta y la lista de la compra. El cálculo está en src/lib/ingredients.ts.

import { fmtNum } from "@/lib/progress";

/** Alimento en gramos con sus valores por 100 g copiados al añadirlo. */
export type FoodIngredient = {
  name: string; qty: number; unit: "g"; food_id: string | null;
  kcal100: number; protein100: number; fat100: number; carbs100: number;
};
export type Ingredient = string | FoodIngredient;

export const isFood = (i: Ingredient): i is FoodIngredient => typeof i === "object" && i !== null;

/** "150 g Pechuga de pollo", o la línea escrita sin su guion ("- 120 g pan"). Nunca kcal ni macros. */
export const ingredientText = (i: Ingredient): string =>
  isFood(i) ? `${fmtNum(i.qty)} ${i.unit} ${i.name}` : i.replace(/^\s*[-–•·*]\s*/, "");
