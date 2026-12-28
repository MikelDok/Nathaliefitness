// Importar el documento de Nathalie (PDF o Word): tabla semanal de comidas, consejos
// y tablas de entreno "DÍA n · SERIES · REPETICIONES · DESCANSO".
// Lógica pura, sin red ni IA: recibe el texto y las líneas de cada página
// (src/lib/pdfPages.ts, src/lib/docxPages.ts) y devuelve lo que hay que revisar antes de guardar.
// Regla: nada se inventa y nada se pierde. Lo que no es un número ("FALLO",
// "NECESARIO") se guarda como texto o como nota, y el texto fuera de las
// tablas va a las indicaciones. Prueba: node scripts/probar-importar.mjs

import { MEAL_SLOTS } from "@/lib/meals";
import { MAX_SETS, target, toScheme } from "@/lib/scheme";
import { normalize } from "@/lib/text";

// ---------- Página leída (y hacia abajo, en puntos) ----------
export type TextItem = { s: string; x: number; y: number; w: number; h: number };
/** Borde vertical (at = x, de from a to en y) u horizontal (at = y). */
export type Edge = { at: number; from: number; to: number };
export type DocPage = { width: number; height: number; texts: TextItem[]; v: Edge[]; h: Edge[]; images: number };

// ---------- Resultado ----------
export type ParsedMeal = {
  week: number; day: number; row: number; name: string;
  /** el documento no trae título: el nombre sale de los ingredientes */
  derivedName: boolean;
  ingredients: string[]; instructions: string | null;
};
export type ParsedExercise = {
  name: string; scheme: string; rest: number | null; note: string | null;
  muscle: string;
  /** lo que ponía en el documento: "3 · 10-12/10-12 · 1 MIN" */
  source: string;
};
export type ParsedDay = { title: string; exercises: ParsedExercise[] };
export type ParsedPlan = {
  meals: ParsedMeal[]; mealWeeks: number;
  /** franja de cada fila de la tabla de comidas */
  slots: string[];
  /** las franjas venían escritas en el documento */
  slotsFromDoc: boolean;
  days: ParsedDay[];
  mealNotes: string; trainingNotes: string;
  warnings: string[];
};

const WEEKDAYS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
export const WEEKDAY_LABELS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const TOL = 3;

// ---------- Texto ----------
type Line = { text: string; x: number; y: number; h: number };

/** Une los trozos de texto en líneas (misma altura), con espacio donde hay hueco. */
export function toLines(items: TextItem[]): Line[] {
  const rows: TextItem[][] = [];
  for (const it of [...items].filter((t) => t.s.trim()).sort((a, b) => a.y - b.y)) {
    const row = rows.find((r) => Math.abs(r[0].y - it.y) < Math.max(2, it.h * 0.35));
    if (row) row.push(it); else rows.push([it]);
  }
  return rows.map((r) => {
    r.sort((a, b) => a.x - b.x);
    let text = "", end = r[0].x;
    for (const it of r) {
      if (text && it.x - end > it.h * 0.12) text += " ";
      text += it.s;
      end = it.x + it.w;
    }
    return { text: text.replace(/\s+/g, " ").trim(), x: r[0].x, y: r[0].y, h: Math.max(...r.map((i) => i.h)) };
  }).filter((l) => l.text);
}

const joined = (items: TextItem[]) => toLines(items).map((l) => l.text).join(" ");

/** "JUDÍAS VERDES CON…" → "Judías verdes con…". Lo que no va en mayúsculas no cambia. */
export function sentence(s: string): string {
  const t = s.replace(/\s+/g, " ").trim();
  if (t !== t.toUpperCase()) return t;
  const low = t.toLowerCase();
  // "BARRA Z" conserva la letra suelta del final
  return (low.charAt(0).toUpperCase() + low.slice(1)).replace(/ [b-df-hj-np-z]$/, (m) => m.toUpperCase());
}

// ---------- Rejilla ----------
/** Posiciones de los bordes que cruzan una coordenada, sin repetir. */
function cuts(edges: Edge[], across: number): number[] {
  const out: number[] = [];
  for (const at of edges.filter((e) => e.from - TOL <= across && across <= e.to + TOL).map((e) => e.at).sort((a, b) => a - b)) {
    if (!out.length || at - out[out.length - 1] > TOL) out.push(at);
  }
  return out;
}

/** Columna que contiene un texto de cabecera: entre los bordes más cercanos. */
function columnOf(page: DocPage, head: Line & { w: number }): [number, number] {
  const mid = head.x + head.w / 2;
  const xs = cuts(page.v, head.y - head.h / 3);
  return [
    Math.max(-Infinity, ...xs.filter((x) => x < mid)),
    Math.min(Infinity, ...xs.filter((x) => x > mid)),
  ];
}

const center = (t: TextItem) => t.x + t.w / 2;
const inside = (t: TextItem, [a, b]: [number, number], y0: number, y1: number) =>
  center(t) > a && center(t) < b && t.y > y0 && t.y <= y1 + 1;

/** Trozos seguidos de una misma línea y celda (una palabra puede venir partida). */
function chunks(page: DocPage): (Line & { w: number; items: TextItem[] })[] {
  const out: (Line & { w: number; items: TextItem[] })[] = [];
  for (const t of [...page.texts].filter((i) => i.s.trim()).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const prev = out.find((c) => Math.abs(c.y - t.y) < 2 && t.x >= c.x && t.x - (c.x + c.w) < t.h * 0.6);
    if (prev) {
      prev.text += (t.x - (prev.x + prev.w) > t.h * 0.12 ? " " : "") + t.s;
      prev.w = t.x + t.w - prev.x;
      prev.items.push(t);
    } else out.push({ text: t.s, x: t.x, y: t.y, h: t.h, w: t.w, items: [t] });
  }
  return out;
}

// ---------- Comidas ----------
const BULLET = /^[-–—•·]\s*/;
const QTY = /^\d+(?:[.,]\d+)?\s*(?:(?:g|kg|ml|l|uds?|cdas?|cdtas?)\b\.?\s*)?(?:de\s+)?/i;

/** "100 gr de pechuga" → "100 g pechuga": así la lista de la compra suma bien. */
const cleanIngredient = (s: string) =>
  s.replace(/^(\d+(?:[.,]\d+)?)\s*(?:grs?|g)\.?\s+(?:de\s+)?/i, "$1 g ").trim();

/** "15 g nuez" se lee mejor como "nueces" en el nombre del plato. */
const PLURAL: Record<string, string> = {
  nuez: "nueces", almendra: "almendras", avellana: "avellanas", anacardo: "anacardos",
  cacahuete: "cacahuetes", pistacho: "pistachos", arandano: "arándanos", fresa: "fresas",
};

/**
 * Propone un nombre para una comida sin título, solo con sus alimentos
 * (reglas fijas, sin IA): "Pan wasa con lomo embuchado", "Batido de proteína
 * con nueces". Como mucho tres; la lista de ingredientes va siempre completa.
 */
export function nameFromIngredients(list: string[]): string {
  let names = list.map((i) => i.replace(QTY, "").replace(/\s*\([^)]*\)/g, "").replace(/\s*\d+(?:[.,]\d+)?\s*%/g, "").trim())
    .filter(Boolean).map((n) => PLURAL[normalize(n)] ?? n);
  // proteína en polvo + bebida o leche = batido
  const powder = names.find((n) => /proteina en polvo|^whey|proteina whey/.test(normalize(n)));
  const drink = names.find((n) => /^(bebida|leche|agua)\b/.test(normalize(n)));
  if (powder && drink) names = ["batido de proteína", ...names.filter((n) => n !== powder && n !== drink)];
  names = names.slice(0, 3);
  const text = names.length > 1 ? `${names[0]} con ${names.slice(1).join(" y ")}` : names[0] ?? "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Celda de la tabla → comida: título, "- ingredientes" y "*notas". */
export function parseMealCell(lines: string[]): Pick<ParsedMeal, "name" | "derivedName" | "ingredients" | "instructions"> | null {
  const title: string[] = [], ingredients: string[] = [], notes: string[] = [];
  let into = title;
  for (const raw of lines.map((l) => l.trim()).filter(Boolean)) {
    if (BULLET.test(raw)) { into = ingredients; into.push(raw.replace(BULLET, "")); }
    else if (raw.startsWith("*")) { into = notes; into.push(raw.replace(/^\*+\s*/, "")); }
    else if (into === title || !into.length) into.push(raw);
    else into[into.length - 1] += ` ${raw}`; // la línea sigue a la anterior
  }
  if (!title.length && !ingredients.length && !notes.length) return null;
  const ing = ingredients.map(cleanIngredient).filter(Boolean);
  const own = sentence(title.join(" "));
  return {
    name: own || nameFromIngredients(ing) || "Comida",
    derivedName: !own,
    ingredients: ing,
    instructions: notes.map((n) => n.charAt(0).toUpperCase() + n.slice(1)).join("\n") || null,
  };
}

/** Franjas por defecto según las filas de la tabla. */
export function defaultSlots(rows: number): string[] {
  if (rows <= 1) return ["Comida"].slice(0, rows);
  if (rows === 2) return ["Comida", "Cena"];
  if (rows === 3) return ["Desayuno", "Comida", "Cena"];
  if (rows === 4) return ["Desayuno", "Comida", "Snack", "Cena"];
  if (rows === 5) return ["Desayuno", "Almuerzo", "Comida", "Snack", "Cena"];
  return Array.from({ length: rows }, (_, i) => MEAL_SLOTS[i] ?? "Picoteo");
}

/** Franja escrita en el documento ("MEDIA MAÑANA", "Merienda"…). */
function slotFromLabel(label: string): string | null {
  const s = normalize(label);
  if (!s) return null;
  if (/media manana|almuerzo/.test(s)) return "Almuerzo";
  if (/merienda|snack|media tarde/.test(s)) return "Snack";
  return MEAL_SLOTS.find((m) => s.includes(normalize(m))) ?? null;
}

type MealTable = { cells: { day: number; row: number; lines: string[] }[]; labels: (string | null)[]; used: Set<TextItem> };

function readMealTable(page: DocPage): MealTable | null {
  const heads = chunks(page)
    .map((c) => ({ ...c, day: WEEKDAYS.indexOf(normalize(c.text).trim()) }))
    .filter((c) => c.day >= 0);
  const first = heads[0];
  const line = first ? heads.filter((c) => Math.abs(c.y - first.y) < 4) : [];
  if (line.length < 3) return null;

  const used = new Set<TextItem>(line.flatMap((c) => c.items));
  const cols = line.map((c) => ({ day: c.day + 1, range: columnOf(page, c) }));
  // filas: bordes horizontales que cruzan la primera columna, bajo la cabecera
  const left = Math.min(...line.map((c) => c.x + c.w / 2));
  const ys = cuts(page.h, left).filter((y) => y > first.y);
  if (ys.length < 2) return null;
  const cells: MealTable["cells"] = [], labels: MealTable["labels"] = [];
  let row = 0;
  for (let i = 0; i < ys.length - 1; i++) {
    const found = cols.map((c) => ({ day: c.day, items: page.texts.filter((t) => t.s.trim() && inside(t, c.range, ys[i], ys[i + 1])) }));
    if (!found.some((f) => f.items.length)) continue;
    const minX = Math.min(...cols.map((c) => c.range[0]));
    const label = Number.isFinite(minX)
      ? page.texts.filter((t) => t.s.trim() && inside(t, [-Infinity, minX], ys[i], ys[i + 1])) : [];
    const slot = slotFromLabel(joined(label));
    if (slot) label.forEach((t) => used.add(t));
    labels.push(slot);
    for (const f of found) {
      f.items.forEach((t) => used.add(t));
      const lines = toLines(f.items).map((l) => l.text);
      if (lines.length) cells.push({ day: f.day, row, lines });
    }
    row++;
  }
  return cells.length ? { cells, labels, used } : null;
}

// ---------- Entreno ----------
/** "2 MIN" → 120 · "1.5MIN" → 90 · "90 s" → 90 · "1'30" → 90. Otra cosa → null. */
export function parseRestText(raw: string): number | null {
  const s = normalize(raw).replace(/\s+/g, "").replace(",", ".");
  let m = s.match(/^(\d+)(?:'|min|m|:)(\d{1,2})(?:''|"|s|seg|segundos)?$/);
  if (m) return +m[1] * 60 + +m[2];
  m = s.match(/^(\d+(?:\.\d+)?)(?:'|m|min|mins|minutos?)\.?$/);
  if (m) return Math.round(+m[1] * 60);
  m = s.match(/^(\d+)(?:''|"|s|seg|segs|segundos?)\.?$/);
  return m ? +m[1] : null;
}

/** Series + repeticiones del documento → esquema de la app y nota para la clienta. */
export function parseSets(series: string, reps: string): { scheme: string; note: string | null; perSide: boolean } {
  const n = /^\d+$/.test(series.trim()) ? +series.trim() : 0;
  const r = reps.trim().replace(/[–—]/g, "-").replace(/\s*([-/])\s*/g, "$1");
  const asText = () => ({
    scheme: [series.trim(), sentence(reps).toLowerCase()].filter(Boolean).join(" x ") || "Sin indicar",
    note: null, perSide: false,
  });
  if (n < 1 || n > MAX_SETS || !/^\d+(-\d+)?(\/\d+(-\d+)?)*$/.test(r)) return asText();
  const parts = r.split("/").map((p) => {
    const [a, b] = p.split("-");
    return target(+a, b ? +b : +a);
  });
  const all = (i: number) => toScheme(Array.from({ length: n }, () => parts[i]));
  if (parts.length === 1) return { scheme: all(0), note: null, perSide: false };
  if (parts.length === n) return { scheme: toScheme(parts), note: null, perSide: false };
  // "10-12/10-12" en 3 series: no son dos series, son los dos lados
  const [a, b] = parts;
  if (parts.length === 2 && a.min === b.min && a.max === b.max) {
    return { scheme: all(0), note: `${r} en cada serie: un lado y el otro.`, perSide: true };
  }
  return asText();
}

const MUSCLE_RULES: [RegExp, string][] = [
  [/calentamiento|movilidad|estiramiento/, "Movilidad"],
  [/cardio|cinta|eliptica|bici|escaladora|caminar/, "Cardio"],
  [/crunch|abdominal|plancha|hollow|dead bug|pallof/, "Core"],
  [/femoral|peso muerto|isquio|buenos dias/, "Isquiotibial"],
  [/hip thrust|glute|abduccion|puente|bulgara/, "Glúteos"],
  [/gemelo|soleo/, "Gemelos"],
  [/sentadilla|prensa|cuadriceps|zancada|cajon|hack|aductor/, "Cuádriceps"],
  [/triceps|frances|fondos/, "Tríceps"],
  [/face pull|pajaro|militar|\blateral|hombro|arnold/, "Hombros"],
  [/dominada|jalon|remo|pull ?over|espalda/, "Espalda"],
  [/biceps|curl|martillo|predicador/, "Bíceps"],
  [/banca|pecho|apertura|cruce|flexion/, "Pecho"],
  [/antebrazo|muneca/, "Antebrazos"],
];
/** Grupo muscular probable (Nathalie lo confirma en la revisión). */
export function guessMuscle(name: string, dayTitle = ""): string {
  for (const s of [normalize(name), normalize(dayTitle)]) {
    // en el título del día manda el primer grupo que se nombra
    const hits = MUSCLE_RULES.map(([re, m]) => ({ m, i: s.search(re) })).filter((x) => x.i >= 0);
    if (hits.length) return s === normalize(name) ? hits[0].m : hits.sort((a, b) => a.i - b.i)[0].m;
  }
  return "Core";
}

type Cols = { name: [number, number]; series: [number, number]; reps: [number, number]; rest: [number, number] };

function readTraining(page: DocPage, days: ParsedDay[], prev: Cols | null, sides: string[]): { cols: Cols | null; used: Set<TextItem> } {
  const used = new Set<TextItem>();
  const all = chunks(page);
  const is = (re: RegExp) => all.filter((c) => re.test(normalize(c.text).trim()));
  const series = is(/^series$/), reps = is(/^(repeticiones|reps\.?)$/), rests = is(/^descansos?$/), dayHeads = is(/^dia ?\d+$/);
  const blocks = series.flatMap((s) => {
    const r = reps.find((x) => Math.abs(x.y - s.y) < 4), d = rests.find((x) => Math.abs(x.y - s.y) < 4);
    return r ? [{ s, r, d }] : [];
  }).sort((a, b) => a.s.y - b.s.y);
  let cols = prev;

  const rows = (c: Cols, from: number, to: number, day: ParsedDay) => {
    const mid = (Math.max(c.series[0], 0) + Math.min(c.series[1], page.width)) / 2;
    const ys = cuts(page.h, mid).filter((y) => y > from - TOL && y < to + TOL);
    for (let i = 0; i < ys.length - 1; i++) {
      const get = (col: [number, number]) => page.texts.filter((t) => t.s.trim() && inside(t, col, ys[i], ys[i + 1]));
      const [nm, se, re, de] = [get(c.name), get(c.series), get(c.reps), get(c.rest)];
      const name = sentence(joined(nm));
      if (!name || (!se.length && !re.length)) continue;
      [nm, se, re, de].flat().forEach((t) => used.add(t));
      const [st, rt, dt] = [joined(se), joined(re), joined(de)];
      const sets = parseSets(st, rt);
      const rest = parseRestText(dt);
      if (sets.perSide) sides.push(`${name} (día ${days.indexOf(day) + 1}, ${st} de ${rt})`);
      const notes = [sets.note, dt && rest == null ? `Descanso: ${sentence(dt).toLowerCase()}.` : null].filter(Boolean);
      day.exercises.push({
        name, scheme: sets.scheme, rest, note: notes.join("\n") || null,
        muscle: guessMuscle(name, day.title), source: [st, rt, dt].filter(Boolean).join(" · "),
      });
    }
  };

  // tabla que sigue de la página anterior, sin repetir la cabecera
  const top = blocks.length ? Math.min(...blocks.map((b) => b.s.y)) - 40 : page.height;
  if (prev && days.length) rows(prev, 0, top, days[days.length - 1]);

  blocks.forEach((b, i) => {
    const lim = blocks[i + 1];
    const c: Cols = {
      name: [-Infinity, columnOf(page, b.s)[0]], series: columnOf(page, b.s), reps: columnOf(page, b.r),
      rest: b.d ? columnOf(page, b.d) : [Infinity, Infinity],
    };
    cols = c;
    // el "DÍA n" y el título ("GLÚTEO + FEMORAL") están a la altura de la cabecera o encima
    const near = (y: number) => y > b.s.y - 45 && y < b.s.y + 12;
    const head = dayHeads.find((x) => near(x.y));
    const titleItems = page.texts.filter((t) => t.s.trim() && center(t) > c.series[0] && t.y > b.s.y - 45 && t.y < b.s.y - 4 && !used.has(t));
    const day: ParsedDay = { title: sentence(joined(titleItems)), exercises: [] };
    [...b.s.items, ...b.r.items, ...(b.d?.items ?? []), ...(head?.items ?? []), ...titleItems].forEach((t) => used.add(t));
    days.push(day);
    rows(c, b.s.y, lim ? lim.s.y - 25 : page.height, day);
  });
  return { cols, used };
}

// ---------- Texto suelto (consejos) ----------
/** Párrafos: empieza uno nuevo con viñeta o con un hueco mayor que el interlineado. */
export function paragraphs(items: TextItem[]): string {
  const lines = toLines(items);
  const out: string[] = [];
  let last: Line | null = null;
  for (const l of lines) {
    const bullet = /^[\uf000-\uf0ff•▪➢➤✓✔●○◦]\s*|^o\s+(?=[A-ZÁÉÍÓÚ])/.exec(l.text);
    const text = bullet ? l.text.slice(bullet[0].length) : l.text;
    const gap = last ? l.y - last.y : 0;
    if (!last || bullet || gap > l.h * 1.9 || Math.abs(l.h - last.h) > 2) out.push(text);
    else out[out.length - 1] += ` ${text}`;
    last = l;
  }
  return out.map((p) => p.trim()).filter(Boolean).map(sentence).join("\n\n");
}

// ---------- Documento completo ----------
export function parseDocument(pages: DocPage[]): ParsedPlan {
  const warnings: string[] = [];
  const meals: ParsedMeal[] = [], days: ParsedDay[] = [];
  const sides: string[] = [], mealText: string[] = [], trainText: string[] = [];
  let labels: (string | null)[] = [], rowCount = 0, week = 0, cols: Cols | null = null;

  pages.forEach((page, i) => {
    let used = new Set<TextItem>();
    const table = readMealTable(page);
    if (table) {
      week++;
      if (week > 4) warnings.push(`Un plan admite 4 semanas de comidas: la ${week}ª tabla no se importa.`);
      else {
        for (const c of table.cells) {
          const m = parseMealCell(c.lines);
          if (m) meals.push({ week, day: c.day, row: c.row, ...m });
        }
        if (table.labels.length > rowCount) { rowCount = table.labels.length; labels = table.labels; }
      }
      used = table.used;
      cols = null;
    } else {
      const before = days.length;
      const t = readTraining(page, days, cols, sides);
      used = t.used;
      cols = used.size ? t.cols : null;
      if (page.images > 0 && days.length > before) {
        warnings.push(`La página ${i + 1} tiene una imagen: si lleva texto, no se puede leer. Si es el tuyo de siempre (calentamiento, progresión…), añádelo con el enlace que hay bajo las indicaciones del entreno.`);
      }
    }
    const rest = paragraphs(page.texts.filter((t) => t.s.trim() && !used.has(t)));
    if (rest) (days.length ? trainText : mealText).push(rest);
  });

  if (sides.length) {
    warnings.push(`Repeticiones dobles, como “10/10”: se guardan como las series de la tabla, haciendo un lado y el otro en cada una. Revisa que sea así en ${sides.join(", ")}.`);
  }
  const kcal = meals.filter((m) => /kcal|calor[ií]as/i.test(`${m.name} ${m.instructions ?? ""} ${m.ingredients.join(" ")}`));
  if (kcal.length) {
    warnings.push(`El texto de algunas comidas habla de kcal y la clienta lo verá: ${kcal.map((m) => `${m.name} (${WEEKDAY_LABELS[m.day - 1].toLowerCase()})`).join(", ")}.`);
  }
  days.forEach((d, i) => { if (!d.exercises.length) warnings.push(`Día ${i + 1}: no se ha podido leer ningún ejercicio.`); });
  if (days.length > 7) warnings.push("Hay más de 7 días de entreno: solo se importan los 7 primeros.");

  const names = days.slice(0, 7).map((d, i) => (d.title ? `Día ${i + 1}: ${d.title}` : "")).filter(Boolean).join("\n");
  const guess = defaultSlots(rowCount);
  return {
    meals, mealWeeks: Math.min(week, 4),
    slots: guess.map((s, i) => labels[i] ?? s),
    slotsFromDoc: rowCount > 0 && labels.every(Boolean),
    days: days.slice(0, 7),
    mealNotes: mealText.join("\n\n"),
    trainingNotes: [names, ...trainText].filter(Boolean).join("\n\n"),
    warnings,
  };
}

// ---------- Biblioteca ----------
const STOP = new Set(["con", "de", "del", "en", "la", "el", "al", "a", "los", "las", "y"]);
const tokens = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !STOP.has(w));
/** Clave para comparar nombres de ejercicio: "Hip Thrust (barra)" = "HIP THRUST CON BARRA". */
export const exerciseKey = (s: string) => tokens(s).join(" ");

/** Ejercicio igual en la biblioteca y, si no hay, el más parecido (solo se sugiere). */
export function matchExercise<T extends { id: string; name: string }>(name: string, library: T[]): { exact: T | null; similar: T | null } {
  const key = exerciseKey(name), mine = tokens(name);
  const exact = library.find((e) => exerciseKey(e.name) === key) ?? null;
  if (exact) return { exact, similar: null };
  let similar: T | null = null, best = 0;
  for (const e of library) {
    const other = tokens(e.name);
    const common = mine.filter((w) => other.includes(w)).length;
    // uno contiene todas las palabras del otro
    if (common && common === Math.min(mine.length, other.length)) {
      const score = common / Math.max(mine.length, other.length);
      if (score > best) { best = score; similar = e; }
    }
  }
  return { exact: null, similar };
}

/** Texto fijo de Nathalie sobre el entreno; en sus PDF va como imagen y no se puede leer. */
export const TRAINING_TIPS = `Calentamiento y aproximaciones: Comienza siempre con movilidad articular y 2-3 series del primer ejercicio con poco peso y muchas repeticiones. Una vez activado el cuerpo, haz un par de series de aproximación (menos repeticiones y algo más de peso) antes de las series efectivas. Hazlo cada vez que cambies de grupo muscular.

Series efectivas: Son las indicadas en la tabla.

Repeticiones: Trabaja dentro del rango propuesto (por ejemplo, 8-10). La serie será válida si llegas a ese rango con una sensación de esfuerzo alta.

Progresión: Aumenta el peso cuando domines el rango más alto de repeticiones en todas las series.

Respiración: Inhala antes de empezar la repetición, mantén el aire durante el movimiento y exhala al finalizar.

Sobrecarga progresiva: Mejora constante: más peso, más repeticiones, menos descanso o más series.`;
