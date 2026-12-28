// Biblioteca de recetas de la entrenadora (0020): tipos, lectura, fotos y
// paso de receta a comida. La clienta no lee recetas: solo ve las comidas
// de su plan, que son COPIAS (cambiar o borrar una receta no toca los planes).

import type { SupabaseClient } from "@supabase/supabase-js";
import { dishTotals, isFoodDish, perServing, type Ingredient } from "@/lib/ingredients";
import { compressImage, MAX_IMAGE_BYTES, MAX_RAW_IMAGE_BYTES } from "@/lib/media";

export type RecipeCategory = { id: string; name: string; position: number };
export type Recipe = {
  id: string; category_id: string | null; name: string;
  /** raciones que salen; los ingredientes son de la receta entera y los macros, de UNA ración */
  servings: number;
  kcal: number | null; protein_g: number | null; fat_g: number | null; carbs_g: number | null;
  ingredients: Ingredient[] | null; instructions: string | null; photo_url: string | null;
};
/** Campos que pasan de una receta a una comida y al revés. */
export type DishFields = Omit<Recipe, "id" | "category_id" | "servings">;

export const RECIPE_BUCKET = "recipe-photos";
export const RECIPE_SELECT = "id,category_id,name,servings,kcal,protein_g,fat_g,carbs_g,ingredients,instructions,photo_url";

/** Lado mayor de la foto guardada: nítida en la ficha del plato y ligera en el móvil (~100-200 KB). */
const PHOTO_SIDE = 1000;

/** Textarea → líneas de ingrediente (admite el guion de OneNote: "- 120 g pan"). Vacío → null. */
export function toLines(text: string): string[] | null {
  const lines = text.split("\n").map((s) => s.trim()).filter(Boolean);
  return lines.length ? lines : null;
}

/** Copia de una receta o comida solo con los campos del plato. */
export function dishOf(r: DishFields): DishFields {
  return {
    name: r.name, kcal: r.kcal, protein_g: r.protein_g, fat_g: r.fat_g, carbs_g: r.carbs_g,
    ingredients: r.ingredients, instructions: r.instructions, photo_url: r.photo_url,
  };
}

/** Receta → comida: una ración, con los gramos repartidos y sus totales. */
export function recipeDish(r: Recipe): DishFields {
  if (!isFoodDish(r.ingredients)) return dishOf(r);
  const ingredients = perServing(r.ingredients!, r.servings);
  return { ...dishOf(r), ingredients, ...dishTotals(ingredients) };
}

/** Categorías (por su orden) y recetas (por nombre) de la coach que ha iniciado sesión. */
export async function fetchLibrary(sb: SupabaseClient) {
  const [{ data: cats, error: e1 }, first] = await Promise.all([
    sb.from("recipe_categories").select("id,name,position").order("position").order("created_at"),
    sb.from("recipes").select(RECIPE_SELECT).order("name"),
  ]);
  let { data: recs, error: e2 } = first as { data: unknown[] | null; error: typeof first.error };
  if (e2?.code === "42703") { // sin la 0030 aún no hay raciones: se leen igual
    const old = await sb.from("recipes").select(RECIPE_SELECT.replace("servings,", "")).order("name");
    recs = (old.data as unknown as Recipe[] | null)?.map((r) => ({ ...r, servings: 1 })) ?? null;
    e2 = old.error;
  }
  if (e1 || e2) console.error("[Recetas]", e1 || e2);
  return {
    categories: (cats as RecipeCategory[]) || [],
    recipes: (recs as Recipe[]) || [],
    error: !!(e1 || e2),
  };
}

export type RecipeGroup = { category: RecipeCategory | null; recipes: Recipe[] };

/** Recetas agrupadas en el orden de las categorías; "Sin categoría" al final. Solo grupos con recetas. */
export function groupRecipes(categories: RecipeCategory[], recipes: Recipe[]): RecipeGroup[] {
  const sorted = [...recipes].sort((a, b) => a.name.localeCompare(b.name, "es"));
  const known = new Set(categories.map((c) => c.id));
  const groups: RecipeGroup[] = categories.map((c) => ({
    category: c, recipes: sorted.filter((r) => r.category_id === c.id),
  }));
  groups.push({ category: null, recipes: sorted.filter((r) => !r.category_id || !known.has(r.category_id)) });
  return groups.filter((g) => g.recipes.length > 0);
}

/** Búsqueda por nombre sin distinguir mayúsculas ni tildes. */
export { normalize } from "@/lib/text";

// ---------- Fotos (bucket público recipe-photos) ----------

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1).replace(".", ",");

/** Comprueba y comprime una foto antes de subirla (solo imágenes). */
export async function preparePhoto(file: File): Promise<{ file: File } | { error: string }> {
  if (!file.type.startsWith("image/")) return { error: "Elige una foto (JPG, PNG o WebP)." };
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    return { error: `La foto ocupa ${mb(file.size)} MB y es demasiado grande para procesarla.` };
  }
  const out = await compressImage(file, PHOTO_SIDE, 0.78);
  if (!/^image\/(jpeg|png|webp)$/.test(out.type)) {
    return { error: "No se pudo leer esa foto (¿HEIC?). Prueba con una captura o un JPG." };
  }
  if (out.size > MAX_IMAGE_BYTES) {
    return { error: `La foto ocupa ${mb(out.size)} MB y el máximo son ${mb(MAX_IMAGE_BYTES)} MB.` };
  }
  return { file: out };
}

/** Sube a {coach_id}/{uuid}.ext y devuelve la URL pública. */
export async function uploadPhoto(sb: SupabaseClient, coachId: string, file: File): Promise<{ url: string } | { error: string }> {
  const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
  const path = `${coachId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from(RECIPE_BUCKET).upload(path, file, {
    contentType: file.type, cacheControl: "31536000", // la ruta nunca se reutiliza
  });
  if (error) {
    console.error("[Recetas] No se pudo subir la foto:", error);
    return { error: "No se pudo subir la foto. Inténtalo de nuevo." };
  }
  return { url: sb.storage.from(RECIPE_BUCKET).getPublicUrl(path).data.publicUrl };
}

/** Ruta dentro del bucket a partir de la URL pública; null si no es de recipe-photos. */
export function photoPath(url: string | null): string | null {
  if (!url) return null;
  const i = url.indexOf(`/${RECIPE_BUCKET}/`);
  return i === -1 ? null : decodeURIComponent(url.slice(i + RECIPE_BUCKET.length + 2).split("?")[0]);
}

/**
 * Intenta borrar una foto que ya no usa esta receta o comida. La policy de
 * delete (0020) no deja borrar un archivo al que apunte cualquier comida o
 * receta: si sigue en uso, no se borra nada (y no es un error).
 */
export async function removePhotoIfUnused(sb: SupabaseClient, url: string | null) {
  const path = photoPath(url);
  if (!path) return;
  const { error } = await sb.storage.from(RECIPE_BUCKET).remove([path]);
  if (error) console.error("[Recetas] No se pudo limpiar la foto anterior:", error);
}
