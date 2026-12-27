// Consultas a Open Food Facts. SOLO servidor (ruta /api/alimentos).
// Condiciones de su API (diciembre 2026): User-Agent propio con contacto,
// 10 búsquedas/min y 15 fichas/min por IP, y nada de buscar mientras se
// teclea ("you would be blocked very quickly"). Datos con licencia ODbL.

import { offIdentity, offToFood, searchWords, type Food, type OffLookup, type OffProduct } from "@/lib/foods";

const USER_AGENT = "NEA-Fitness/1.0 (dok983@gmail.com)";
const LIMITS = { search: 10, product: 15 }; // por minuto
const recent: Record<keyof typeof LIMITS, number[]> = { search: [], product: [] };

export class OffUnavailable extends Error {}

/** Cupo por instancia del servidor: mejor avisar aquí que arriesgarse a un bloqueo de la IP. */
function takeTurn(kind: keyof typeof LIMITS) {
  const now = Date.now();
  recent[kind] = recent[kind].filter((t) => now - t < 60_000);
  if (recent[kind].length >= LIMITS[kind]) {
    throw new OffUnavailable("Demasiadas consultas seguidas a Open Food Facts. Espera un minuto.");
  }
  recent[kind].push(now);
}

async function getJson(url: string): Promise<{ status: number; body: Record<string, unknown> | null }> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      cache: "no-store", signal: AbortSignal.timeout(8000),
    });
    // saturado, responde 503 con una página HTML
    const body = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
    return { status: res.status, body };
  } catch (e) {
    console.error("[OFF]", e);
    throw new OffUnavailable("Open Food Facts no responde. Inténtalo en un rato.");
  }
}

/** Busca por texto productos que se venden en España, solo con los 4 valores por 100 g. */
export async function offSearch(q: string): Promise<Food[]> {
  const words = searchWords(q); // solo letras y cifras: nada de sintaxis de Lucene
  if (!words.length) return [];
  takeTurn("search");
  const params = new URLSearchParams({
    q: `${words.join(" ")} countries:"en:spain"`, langs: "es", page_size: "40",
    fields: "code,product_name,brands,nutriments",
  });
  const { status, body } = await getJson(`https://search.openfoodfacts.org/search?${params}`);
  if (status !== 200 || !Array.isArray(body?.hits)) {
    console.error("[OFF] búsqueda:", status, body?.errors);
    throw new OffUnavailable("Open Food Facts no responde. Inténtalo en un rato.");
  }
  return (body.hits as OffProduct[]).map(offToFood).filter((f): f is Food => !!f);
}

/** Ficha por código de barras. Sin alimento pero con identity: existe y le faltan valores. */
export async function offProduct(code: string): Promise<OffLookup> {
  takeTurn("product");
  const { status, body } = await getJson(
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}?fields=code,product_name,product_name_es,brands,nutriments`);
  const p = body?.product as OffProduct | undefined;
  if (status === 404 || (status === 200 && body && !p)) return { food: null, identity: null };
  if (status !== 200 || !p) {
    console.error("[OFF] ficha:", status);
    throw new OffUnavailable("Open Food Facts no responde. Inténtalo en un rato.");
  }
  return { food: offToFood(p), identity: offIdentity(p) };
}
