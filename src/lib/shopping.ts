// Lista de la compra a partir de los ingredientes de las comidas del plan.
// La usan la clienta (/compra) y la coach (/coach/nutricion/[id]/compra).
// Ingredientes: una línea de texto ("200 g lentejas") o un alimento en gramos.

import { isFood, type Ingredient } from "@/lib/ingredientText";
import { fmtNum } from "@/lib/progress";
import { normalize } from "@/lib/text";

export type Item = { qty: number | null; unit: string; name: string; key: string };

/**
 * Clave estable de un producto: nombre sin tildes, mayúsculas ni espacios de
 * más + unidad, sin la cantidad. Se guarda en shopping_checks (0031): si se
 * cambia cómo se calcula, lo que las clientas tengan marcado se desmarca.
 */
export const itemKey = (name: string, unit: string) =>
  `${normalize(name).replace(/["\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 280)}|${unit}`;

/** Guiones o viñetas al principio de la línea ("- ", "• ", "* ", "– ", "— "). */
const BULLET = /^[\s\-•*–—]+/;

/**
 * "200 g lentejas" → { qty: 200, unit: "g", name: "lentejas" }. Sin cantidad: qty null.
 * Ignora un guion o viñeta inicial ("- 20 g pan wasa"); lo guardado no cambia.
 */
export function parseLine(line: string): Item {
  const clean = line.replace(BULLET, "").trim();
  const m = clean.match(/^(\d+(?:[.,]\d+)?)\s*(g|kg|ml|l|ud|uds|x|tr|cdta|cda)?\.?\s+(.+)$/i);
  if (m) {
    const name = m[3].trim();
    const unit = (m[2] || "x").toLowerCase();
    return { qty: parseFloat(m[1].replace(",", ".")), unit, name, key: itemKey(name, unit) };
  }
  const name = clean;
  return { qty: null, unit: "", name, key: itemKey(name, "") };
}

/**
 * Suma los ingredientes de las comidas (mismo nombre y unidad = misma
 * línea) y multiplica por personas. Orden alfabético. Un alimento de la base
 * se suma consigo mismo aunque le hayan cambiado el nombre entre medias
 * (sale con el primero), y también con un texto que se llame igual.
 */
export function aggregate(meals: { ingredients: Ingredient[] | null }[], persons: number): Item[] {
  const map = new Map<string, Item>();
  const foodKey = new Map<string, string>(); // food_id → línea en la que se suma
  meals
    .flatMap((m) => m.ingredients || [])
    .filter((i) => isFood(i) || i.trim())
    .forEach((i) => {
      let it: Item;
      if (isFood(i)) {
        const key = (i.food_id && foodKey.get(i.food_id)) || itemKey(i.name, i.unit);
        if (i.food_id) foodKey.set(i.food_id, key);
        it = { qty: i.qty, unit: i.unit, name: i.name, key };
      } else it = parseLine(i);
      const prev = map.get(it.key);
      if (prev && prev.qty != null && it.qty != null) prev.qty += it.qty;
      else if (!prev) map.set(it.key, { ...it });
    });
  return [...map.values()]
    .map((it) => ({ ...it, qty: it.qty != null ? it.qty * persons : null }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** "1,2 kg · pechuga de pollo", "3 × huevos", "sal ×2". */
export function formatItem(i: Item, persons: number): string {
  if (i.qty == null) return i.name + (persons > 1 ? ` ×${persons}` : "");
  let qty = i.qty, unit = i.unit;
  if (unit === "g" && qty >= 1000) { qty /= 1000; unit = "kg"; }
  if (unit === "ml" && qty >= 1000) { qty /= 1000; unit = "l"; }
  return `${fmtNum(qty, 2)} ${unit === "x" ? "×" : unit} · ${i.name}`;
}

/**
 * Texto plano para pegar en WhatsApp o en una nota, agrupado por
 * categorías (cabecera en negrita de WhatsApp: *Frutas y verduras*).
 */
export function toPlainText(items: Item[], persons: number, title: string, subtitle: string): string {
  const blocks = groupByCategory(items).flatMap((g) => [
    "",
    `*${g.category}*`,
    ...g.items.map((i) => `• ${formatItem(i, persons).replace(" · ", " ")}`),
  ]);
  return [`🛒 Lista de la compra — ${title}`, subtitle, ...blocks].join("\n");
}

// ---------------------------------------------------------------------------
// Categorías del súper (sin IA: diccionario fijo de palabras clave)
// ---------------------------------------------------------------------------

/** Categorías en el orden en que se recorre el súper. */
export const CATEGORIES = [
  "Frutas y verduras",
  "Carne y pescado",
  "Huevos y lácteos",
  "Pan, cereales y legumbres",
  "Despensa",
  "Congelados",
  "Bebidas",
  "Otros",
] as const;
export type Category = (typeof CATEGORIES)[number];

/**
 * Palabras clave por categoría. Si un ingrediente cae en "Otros", añade
 * aquí la palabra (en singular o plural, con o sin tildes: da igual).
 * Puede ser una expresión de varias palabras ("tomate frito"): gana la
 * expresión más larga que aparezca en el ingrediente, así "tomate frito"
 * va a Despensa aunque "tomate" sea de Frutas y verduras. Se comparan
 * palabras enteras: "pan" no atrapa "panceta".
 */
export const CATEGORY_KEYWORDS: Record<Exclude<Category, "Otros">, string[]> = {
  "Frutas y verduras": [
    // frutas
    "fruta", "manzana", "pera", "platano", "banana", "naranja", "mandarina", "limon", "lima",
    "fresa", "fresón", "frutos rojos", "frutos del bosque", "arandano", "frambuesa", "mora",
    "kiwi", "piña", "melon", "sandia", "uva", "melocoton", "nectarina", "paraguayo",
    "albaricoque", "ciruela", "mango", "papaya", "granada", "higo", "cereza", "caqui", "pomelo",
    "aguacate", "datil",
    // verduras y hortalizas
    "verdura", "verduras salteadas", "hortaliza", "ensalada", "tomate", "tomate cherry",
    "lechuga", "canonigo", "rucula", "espinaca", "brotes", "mezclum", "kale", "brocoli",
    "coliflor", "calabacin", "berenjena", "pimiento", "cebolla", "cebolleta", "ajo", "puerro",
    "zanahoria", "pepino", "apio", "champiñon", "seta", "calabaza", "esparrago",
    "judia verde", "alcachofa", "col", "repollo", "lombarda", "coles de bruselas", "remolacha",
    "rabano", "patata", "boniato", "batata", "jengibre", "perejil", "cilantro",
    "albahaca fresca", "hierbabuena", "menta",
    // de la base de alimentos (0026)
    "acelga", "escarola", "endibia", "romanesco", "pak choi", "grelo", "nabiza", "guindilla", "apionabo", "hinojo", "cardo", "tirabeque", "haba tierna", "edamame", "nabo", "chirivia", "rabanito", "okra", "boletus", "yuca", "clementina", "chirimoya", "nispero", "maracuya", "lichi", "castaña", "coco fresco",
  ],
  "Carne y pescado": [
    // carne
    "carne", "pollo", "pechuga", "contramuslo", "muslo", "alita", "pavo", "fiambre de pavo",
    "ternera", "buey", "vacuno", "carne picada", "hamburguesa", "cerdo", "lomo", "solomillo",
    "secreto", "costilla", "conejo", "cordero", "jamon", "jamon serrano", "jamon cocido",
    "jamon york", "panceta", "bacon", "beicon", "chorizo", "salchicha", "cecina",
    // pescado y marisco
    "pescado", "pescado blanco", "merluza", "bacalao", "salmon", "salmon ahumado", "atun",
    "bonito", "dorada", "lubina", "sardina", "boqueron", "caballa", "trucha", "rape",
    "lenguado", "gallo", "emperador", "pez espada", "gamba", "langostino", "mejillon",
    "calamar", "sepia", "pulpo", "almeja", "surimi", "marisco",
    // de la base de alimentos (0026)
    "salami", "mortadela", "chuleta", "pate", "abadejo", "anchoa", "arenque", "jurel", "rodaballo", "fletan", "gallineta", "salmonete", "langosta", "bogavante", "vieira",
  ],
  "Huevos y lácteos": [
    "huevo", "clara", "claras de huevo", "yema", "yogur", "yogur griego", "yogur natural",
    "skyr", "kefir", "queso", "queso fresco", "queso fresco batido", "queso batido",
    "requeson", "cottage", "mozzarella", "havarti", "feta", "parmesano", "queso rallado",
    "queso light", "leche", "leche desnatada", "leche semidesnatada", "mantequilla", "nata",
    "cuajada", "bebida vegetal", "bebida de soja", "bebida de avena", "bebida de almendra",
    "bebida de arroz", "leche de soja", "leche de avena", "leche de almendra", "tofu",
    // de la base de alimentos (0026)
    "tortilla francesa", "quark", "creme fraiche",
  ],
  "Pan, cereales y legumbres": [
    "pan", "pan integral", "pan de molde", "pan de centeno", "pan wasa", "wasa", "panecillo",
    "biscote", "tostada", "picos", "tortita de arroz", "tortita de maiz", "tortilla de trigo",
    "wrap", "avena", "copos de avena", "harina de avena", "salvado", "harina", "arroz",
    "arroz integral", "arroz basmati", "crema de arroz", "quinoa", "cuscus", "bulgur", "pasta",
    "macarron", "espagueti", "fideo", "tallarin", "cereales", "muesli", "granola",
    "legumbre", "lenteja", "garbanzo", "alubia", "judia blanca", "judia pinta", "frijol",
    "soja texturizada", "guisante",
    // de la base de alimentos (0026)
    "soja seca", "soja cocida", "seitan", "trigo", "trigo sarraceno", "mijo", "cebada", "semola", "semola de maiz", "copos de maiz", "tapioca", "baguette",
  ],
  "Despensa": [
    // aceites, vinagres y salsas
    "aceite", "aceite de oliva", "aove", "vinagre", "salsa", "salsa de soja", "tomate frito",
    "tomate triturado", "tomate natural triturado", "mostaza", "ketchup", "mayonesa", "caldo",
    // especias y condimentos
    "sal", "pimienta", "especias", "oregano", "comino", "pimenton", "canela", "curry",
    "curcuma", "ajo en polvo", "cebolla en polvo", "nuez moscada", "levadura", "bicarbonato",
    // dulces y endulzantes
    "miel", "azucar", "edulcorante", "stevia", "eritritol", "sirope", "cacao", "cacao puro",
    "chocolate", "chocolate negro", "mermelada",
    // frutos secos y semillas
    "frutos secos", "nuez", "nueces", "almendra", "anacardo", "cacahuete", "pistacho",
    "avellana", "crema de cacahuete", "mantequilla de cacahuete", "crema de almendra",
    "semillas", "chia", "lino", "sesamo", "pipas", "coco rallado",
    // conservas
    "conserva", "lata", "bote", "aceituna", "alcaparra", "pepinillo", "encurtido",
    "atun al natural", "atun en aceite", "atun claro", "leche de coco", "maiz dulce",
    "pimiento del piquillo",
    // suplementos
    "proteina", "proteina en polvo", "whey", "creatina",
    // de la base de alimentos (0026)
    "hummus", "maicena", "almidon", "palomitas", "nachos", "piñon", "guacamole", "gelatina", "xilitol", "gazpacho",
  ],
  "Congelados": [
    "congelado", "congelada", "ultracongelado", "helado", "hielo",
  ],
  "Bebidas": [
    "agua", "agua con gas", "cafe", "infusion", "te verde", "te negro", "te rojo", "zumo",
    "refresco", "refresco zero", "bebida isotonica", "kombucha", "cerveza", "cerveza sin alcohol",
    "vino",
    // de la base de alimentos (0026)
    "tonica", "cava", "sidra", "ginebra", "whisky",
  ],
};

/** Si aparece una de estas palabras, lo fresco (fruta, verdura, carne, pescado) va a Despensa: "atún en lata", "tomate frito". */
const PRESERVED = ["lata", "conserva", "bote", "tarro", "frito", "frita", "enlatado", "enlatada"];
/** Si aparece una de estas, va a Congelados: "guisantes congelados". */
const FROZEN = ["congelado", "congelada", "ultracongelado", "ultracongelada"];

/** Minúsculas, sin tildes ni signos, y cada palabra en "singular simple". */
function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // tildes (la ñ pasa a n)
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map(singular);
}

/**
 * Plural simple: quita la "s" final y luego una "e" final, en las dos
 * partes (palabra clave e ingrediente), así tomate/tomates → "tomat",
 * limón/limones → "limon", huevo/huevos → "huevo". Palabras de 3 letras o
 * menos ("sal", "col", "de") no se tocan.
 */
function singular(w: string): string {
  if (w.length <= 3) return w;
  let s = w.endsWith("s") ? w.slice(0, -1) : w;
  if (s.length > 3 && s.endsWith("e")) s = s.slice(0, -1);
  return s;
}

/** Diccionario preparado: palabras de cada expresión, la más larga primero. */
const RULES: { cat: Category; words: string[] }[] = Object.entries(CATEGORY_KEYWORDS)
  .flatMap(([cat, list]) => list.map((k) => ({ cat: cat as Category, words: words(k) })))
  .sort((a, b) => b.words.length - a.words.length);
const PRESERVED_W = new Set(PRESERVED.map(singular));
const FROZEN_W = new Set(FROZEN.map(singular));

/** Posición de la secuencia `needle` dentro de `hay` (palabras enteras) o -1. */
function indexOfWords(hay: string[], needle: string[]): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/**
 * Categoría del súper de un ingrediente ("pechuga de pollo" → Carne y
 * pescado). Gana la palabra clave más larga; a igualdad, la que sale
 * antes en el nombre ("yogur con proteína" → lácteos). Congelado manda
 * sobre todo; lata/conserva/frito pasan lo fresco a Despensa. "sin …" no
 * cuenta ("fletán a la plancha (sin aceite)" no es aceite). Sin
 * coincidencias, "Otros".
 */
export function categorizeItem(name: string): Category {
  const w = words(name.replace(/\bsin\s+\p{L}+/giu, " "));
  if (w.some((x) => FROZEN_W.has(x))) return "Congelados";
  let best: { cat: Category; len: number; pos: number } | null = null;
  for (const r of RULES) {
    if (best && r.words.length < best.len) break; // ya no puede ganar
    const pos = indexOfWords(w, r.words);
    if (pos < 0) continue;
    if (!best || pos < best.pos) best = { cat: r.cat, len: r.words.length, pos };
  }
  if (!best) return "Otros";
  if ((best.cat === "Frutas y verduras" || best.cat === "Carne y pescado") && w.some((x) => PRESERVED_W.has(x)))
    return "Despensa";
  return best.cat;
}

/** Agrupa por categoría, en el orden del súper, solo las que tienen algo; dentro, orden alfabético. */
export function groupByCategory<T extends { name: string }>(items: T[]): { category: Category; items: T[] }[] {
  const by = new Map<Category, T[]>();
  for (const it of items) {
    const c = categorizeItem(it.name);
    by.set(c, [...(by.get(c) || []), it]);
  }
  return CATEGORIES.filter((c) => by.has(c)).map((c) => ({
    category: c,
    items: by.get(c)!.sort((a, b) => a.name.localeCompare(b.name, "es")),
  }));
}

/** "días 1-7", "días 1, 3 y 5", "día 2". */
export function describeDays(days: number[]): string {
  const d = [...days].sort((a, b) => a - b);
  if (d.length === 0) return "ningún día";
  if (d.length === 1) return `día ${d[0]}`;
  const consecutive = d.every((v, i) => i === 0 || v === d[i - 1] + 1);
  if (consecutive) return `días ${d[0]}-${d[d.length - 1]}`;
  return `días ${d.slice(0, -1).join(", ")} y ${d[d.length - 1]}`;
}
