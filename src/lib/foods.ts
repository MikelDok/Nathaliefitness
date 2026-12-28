// Base de alimentos de la entrenadora (0025): cálculo por gramos, búsqueda,
// historial y productos de Open Food Facts (OFF). Todo en gramos y con 4
// valores por 100 g: kcal, proteína, grasa e hidratos (siempre en ese orden).
// Las clientas no ven nada de esto.

import type { SupabaseClient } from "@supabase/supabase-js";
import { round1 } from "@/lib/numbers";
import { normalize } from "@/lib/text";

export type Macros = { kcal: number; protein_g: number; fat_g: number; carbs_g: number };
export type FoodSource = "bls" | "bedca" | "off" | "propio";
/** Alimento sin guardar (id null: producto de OFF aún no usado) o de la base. Valores por 100 g. */
export type Food = Macros & {
  id: string | null; coach_id: string | null; source: FoodSource; source_ref: string | null;
  name: string; brand: string | null;
};
export type SavedFood = Food & { id: string };
export type FoodUse = { food: SavedFood; grams: number; last_used_at: string };

export const FOOD_SELECT = "id,coach_id,source,source_ref,name,brand,kcal,protein_g,fat_g,carbs_g";

export const SOURCE_LABEL: Record<FoodSource, string> = {
  bls: "BLS 4.0, Max Rubner-Institut", bedca: "BEDCA (AESAN)", off: "Open Food Facts", propio: "Mis alimentos",
};

export const foodTitle = (f: Pick<Food, "name" | "brand">) => (f.brand ? `${f.name} (${f.brand})` : f.name);

// ---------- Cálculo ----------

/** Valor por 100 g → valor para esos gramos. Opera con décimas enteras para no arrastrar errores de coma flotante. */
const scale = (per100: number, grams: number) =>
  round1((Math.round(per100 * 10) * Math.round(grams * 10)) / 10000);

/** Los 4 valores de un alimento para una cantidad en gramos, redondeados a 1 decimal. */
export function macrosFor(food: Macros, grams: number): Macros {
  return {
    kcal: scale(food.kcal, grams), protein_g: scale(food.protein_g, grams),
    fat_g: scale(food.fat_g, grams), carbs_g: scale(food.carbs_g, grams),
  };
}

/** Aviso si los 4 valores no pueden ser de 100 g (p. ej. los del envase entero); null si están bien. */
export function per100Problem(m: Macros): string | null {
  if ([m.protein_g, m.fat_g, m.carbs_g].some((n) => n > 100)) return "Ningún macro puede pasar de 100 g por cada 100 g.";
  if (m.kcal > 1000) return "Las kcal por 100 g no pueden pasar de 1.000.";
  return null;
}

// ---------- Códigos de barras ----------

/** ¿Es un código de barras (EAN-8, UPC, EAN-13, GTIN-14)? */
export const isBarcode = (s: string) => /^\d{8,14}$/.test(s.trim());

/** El mismo código con y sin ceros delante (un UPC de 12 cifras es un EAN-13 con un 0). */
export function codeVariants(code: string): string[] {
  const bare = code.trim().replace(/^0+/, "");
  return [...new Set([code.trim(), bare, ...[8, 12, 13, 14].filter((n) => n >= bare.length).map((n) => bare.padStart(n, "0"))])];
}

// ---------- Open Food Facts ----------

/** Producto tal como llega de OFF: el buscador y la ficha usan formatos algo distintos. */
export type OffProduct = {
  code?: string; product_name?: unknown; product_name_es?: unknown;
  brands?: string | string[] | null; nutriments?: Record<string, unknown> | null;
};

const text = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? round1(n) : null;
};

/** Nombre, marca y código de un producto de OFF, aunque le falten valores. */
export function offIdentity(p: OffProduct) {
  const brand = Array.isArray(p.brands) ? p.brands[0] : p.brands?.split(",")[0];
  return {
    name: (text(p.product_name_es) || text(p.product_name)).slice(0, 200),
    brand: text(brand).replace(/^[a-z]{2}:/, "").slice(0, 100) || null, // el buscador antepone "xx:"
    source_ref: text(p.code) || null,
  };
}

/**
 * Producto de OFF → alimento sin guardar. null si le falta el nombre, el
 * código o alguno de los 4 valores por 100 g, o si son imposibles. OFF lo
 * rellenan voluntarios: también se descartan fallos claros como una avena
 * de 3,4 kcal (menos de la mitad de lo que suman su proteína y su grasa)
 * o los kJ escritos en la casilla de las kcal.
 */
export function offToFood(p: OffProduct): Food | null {
  const { name, brand, source_ref } = offIdentity(p);
  const n = p.nutriments || {};
  const [kcal, protein_g, fat_g, carbs_g] =
    ["energy-kcal_100g", "proteins_100g", "fat_100g", "carbohydrates_100g"].map((k) => num(n[k]));
  if (!name || !source_ref || kcal == null || protein_g == null || fat_g == null || carbs_g == null) return null;
  const m = { kcal, protein_g, fat_g, carbs_g };
  if (per100Problem(m) || kcal < (4 * protein_g + 9 * fat_g) / 2) return null;
  // kJ en vez de kcal: al pasarlos a kcal (÷ 4,184) cuadran con los macros
  const fromMacros = 4 * protein_g + 9 * fat_g + 4 * carbs_g;
  if (fromMacros > 10 && Math.abs(kcal / 4.184 - fromMacros) < 0.15 * fromMacros) return null;
  return { id: null, coach_id: null, source: "off", source_ref, name, brand, ...m };
}

export type OffLookup = { food: Food | null; identity: ReturnType<typeof offIdentity> | null };
type OffError = { error: string };

/** Búsquedas ya hechas en esta sesión: repetirlas no gasta cupo de OFF. */
const offCache = new Map<string, unknown>();

/** Llama a la ruta del servidor: el navegador no deja enviar el User-Agent propio que pide OFF. */
async function askOff<T>(sb: SupabaseClient, params: string): Promise<T | OffError> {
  if (offCache.has(params)) return offCache.get(params) as T;
  const { data } = await sb.auth.getSession();
  try {
    const res = await fetch(`/api/alimentos?${params}`, {
      headers: { authorization: `Bearer ${data.session?.access_token || ""}` },
    });
    const body = await res.json();
    if (!res.ok) return { error: body?.error || "Open Food Facts no responde." };
    offCache.set(params, body);
    return body as T;
  } catch (e) {
    console.error("[Alimentos]", e);
    return { error: "No se pudo consultar Open Food Facts. Revisa la conexión." };
  }
}

export const searchOff = (sb: SupabaseClient, q: string) =>
  askOff<{ foods: Food[] }>(sb, `q=${encodeURIComponent(normalize(q.trim()))}`);
export const lookupOff = (sb: SupabaseClient, code: string) =>
  askOff<OffLookup>(sb, `code=${encodeURIComponent(code.trim())}`);

// ---------- Base propia (foods) ----------

/** Palabras de la búsqueda, normalizadas y sin comodines de SQL. */
export const searchWords = (q: string) => normalize(q).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** Primero los que empiezan por lo escrito, luego los que lo llevan al empezar una palabra ("pollo" antes en "Caldo de pollo" que en "Repollo"); a igualdad, los nombres más cortos. */
export function rankFoods<T extends Food>(foods: T[], q: string): T[] {
  const first = searchWords(q)[0] || "";
  const starts = (f: Food) => {
    const name = normalize(f.name);
    return name.startsWith(first) ? 0 : searchWords(name).some((w) => w.startsWith(first)) ? 1 : 2;
  };
  return [...foods].sort((a, b) => starts(a) - starts(b) || a.name.length - b.name.length || a.name.localeCompare(b.name, "es"));
}

/** Busca en la base común y en los suyos: todas las palabras, en nombre o marca. */
export async function searchFoods(sb: SupabaseClient, q: string): Promise<{ foods: SavedFood[]; error: boolean }> {
  const words = searchWords(q);
  if (!words.length) return { foods: [], error: false };
  let query = sb.from("foods").select(FOOD_SELECT);
  for (const w of words) query = query.ilike("search_text", `%${w}%`);
  const { data, error } = await query.limit(100);
  if (error) console.error("[Alimentos]", error);
  return { foods: rankFoods((data as SavedFood[]) || [], q), error: !!error };
}

/** Alimento guardado con ese código de barras; si hay uno propio, gana al de OFF. */
export async function findByCode(sb: SupabaseClient, code: string): Promise<SavedFood | null> {
  const { data, error } = await sb.from("foods").select(FOOD_SELECT)
    .in("source", ["propio", "off"]).in("source_ref", codeVariants(code))
    .order("source", { ascending: false }).limit(1);
  if (error) console.error("[Alimentos]", error);
  return (data?.[0] as SavedFood) ?? null;
}

export async function fetchMine(sb: SupabaseClient): Promise<SavedFood[]> {
  const { data, error } = await sb.from("foods").select(FOOD_SELECT).eq("source", "propio").order("name");
  if (error) console.error("[Alimentos]", error);
  return (data as SavedFood[]) || [];
}

/**
 * Usados recientemente, sin repetir alimento (puede tener una fila por
 * franja). Con `slot`, primero los de esa franja, con los gramos que se le
 * pusieron en ella.
 */
export async function fetchHistory(sb: SupabaseClient, slot = ""): Promise<{ uses: FoodUse[]; error: boolean }> {
  const recent = () => sb.from("food_usage")
    .select(`last_grams,last_used_at,food:foods(${FOOD_SELECT})`)
    .order("last_used_at", { ascending: false }).limit(100);
  const results = await Promise.all(slot ? [recent().eq("slot", slot), recent()] : [recent()]);
  const error = results.find((r) => r.error)?.error;
  if (error) console.error("[Alimentos]", error);
  const rows = results.flatMap((r) => (r.data as unknown as { last_grams: number; last_used_at: string; food: SavedFood | null }[]) || []);
  const seen = new Set<string>();
  const uses: FoodUse[] = [];
  for (const r of rows) {
    if (!r.food || seen.has(r.food.id)) continue;
    seen.add(r.food.id);
    uses.push({ food: r.food, grams: Number(r.last_grams), last_used_at: r.last_used_at });
  }
  return { uses, error: !!error };
}

/** Guarda en foods un producto de OFF la primera vez que se usa; si ya estaba, devuelve el guardado. */
export async function ensureSaved(sb: SupabaseClient, coachId: string, food: Food): Promise<SavedFood | null> {
  if (food.id) return food as SavedFood;
  const saved = food.source_ref ? await findByCode(sb, food.source_ref) : null;
  if (saved) return saved;
  const { id: _id, ...fields } = food;
  void _id;
  const { data, error } = await sb.from("foods").insert({ ...fields, coach_id: coachId }).select(FOOD_SELECT).single();
  if (error) { console.error("[Alimentos]", error); return null; }
  return data as SavedFood;
}

/** Apunta un uso en el historial (slot '' = sin franja). false si no se pudo guardar. */
export async function registerUse(sb: SupabaseClient, coachId: string, food: Food, grams: number, slot = ""): Promise<boolean> {
  const saved = await ensureSaved(sb, coachId, food);
  if (!saved) return false;
  const { error } = await sb.rpc("register_food_use", { p_food: saved.id, p_grams: grams, p_slot: slot });
  if (error) console.error("[Alimentos]", error);
  return !error;
}
