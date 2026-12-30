// Calculadora de necesidades nutricionales y cuestionario inicial (0035).
// El cálculo NO está aquí: lo hace la base (nutrition_recalc) con los valores
// de nutrition_config, porque lo provoca la clienta pero solo lo ve su coach.
// Aquí: tipos, textos, comprobaciones de lo tecleado y avisos.
// Prueba: node scripts/probar-necesidades.mjs

import { validBirth } from "@/lib/birthday";
import { parseNum } from "@/lib/numbers";

export type Sex = "mujer" | "hombre";
export type Job = "sentado" | "activo" | "fisico";
export type Intensity = "baja" | "moderada" | "alta";
export type NeedGoal = "perdida" | "mantenimiento" | "ganancia" | "recomposicion";

type Opt<T> = { value: T; label: string; hint?: string };
export const SEXES: Opt<Sex>[] = [{ value: "mujer", label: "Mujer" }, { value: "hombre", label: "Hombre" }];
export const JOBS: Opt<Job>[] = [
  { value: "sentado", label: "Sentado", hint: "Oficina, estudio, conducir" },
  { value: "activo", label: "Activo", hint: "De pie o andando buena parte del día" },
  { value: "fisico", label: "Físico", hint: "Cargar peso, limpieza, obra" },
];
export const INTENSITIES: Opt<Intensity>[] = [
  { value: "baja", label: "Baja" }, { value: "moderada", label: "Moderada" }, { value: "alta", label: "Alta" },
];
export const NEED_GOALS: Opt<NeedGoal>[] = [
  { value: "perdida", label: "Pérdida de grasa" },
  { value: "mantenimiento", label: "Mantenimiento" },
  { value: "ganancia", label: "Ganancia muscular" },
  { value: "recomposicion", label: "Recomposición", hint: "Perder grasa y ganar músculo a la vez" },
];
export const LEVELS = ["Sedentaria", "Ligera", "Moderada", "Alta"];
export const optLabel = <T extends string>(list: Opt<T>[], v: T) => list.find((o) => o.value === v)?.label ?? v;

// ---------- Cuestionario ----------

export type Intake = {
  client_id: string; sex: Sex; height_cm: number; job: Job; steps: number;
  training_days: number; session_min: number; intensity: Intensity; goal: NeedGoal;
  allergies: string; disliked_foods: string; wanted_foods: string; exercise_prefs: string; updated_at: string;
};
export const PREFS: { key: "allergies" | "disliked_foods" | "wanted_foods" | "exercise_prefs"; label: string; placeholder: string }[] = [
  { key: "allergies", label: "Alergias e intolerancias", placeholder: "P. ej. lactosa, frutos secos… Si no tienes, déjalo vacío" },
  { key: "disliked_foods", label: "Alimentos que no te gustan", placeholder: "P. ej. coliflor, hígado…" },
  { key: "wanted_foods", label: "Alimentos que quieres introducir", placeholder: "P. ej. legumbres, pescado azul…" },
  { key: "exercise_prefs", label: "Preferencias de ejercicio", placeholder: "P. ej. prefiero mancuernas, no me gusta correr…" },
];
export const PREF_MAX = 500;

/** Lo tecleado en el cuestionario, tal cual. */
export type IntakeDraft = {
  sex: Sex | ""; birth: string; height: string; weight: string;
  job: Job | ""; steps: string; days: string; minutes: string; intensity: Intensity | ""; goal: NeedGoal | "";
};
export const EMPTY_DRAFT: IntakeDraft = {
  sex: "", birth: "", height: "", weight: "", job: "", steps: "", days: "", minutes: "", intensity: "", goal: "",
};

const inRange = (raw: string, min: number, max: number, decimals = 0) => {
  const n = parseNum(raw, decimals);
  return n != null && n >= min && n <= max; // NaN no pasa
};

/** Fallos del cuestionario por pantalla (0 sobre ti, 1 día a día, 2 entreno, 3 objetivo). */
export function intakeErrors(d: IntakeDraft, step: number, today: string, askWeight: boolean): string[] {
  const out: string[] = [];
  if (step === 0) {
    if (!d.sex) out.push("Elige tu sexo.");
    if (!validBirth(d.birth, today)) out.push("Revisa tu fecha de nacimiento.");
    if (!inRange(d.height, 100, 230, 1)) out.push("Escribe tu altura en centímetros, por ejemplo 165.");
    if (askWeight && !inRange(d.weight, 30, 300, 1)) out.push("Escribe tu peso en kilos, por ejemplo 64,5.");
  } else if (step === 1) {
    if (!d.job) out.push("Elige tu tipo de trabajo.");
    if (!inRange(d.steps, 0, 60000)) out.push("Escribe tus pasos al día, por ejemplo 6.000.");
  } else if (step === 2) {
    if (!d.days) out.push("Elige cuántos días entrenas.");
    // sin entrenar no se piden duración ni intensidad
    if (d.days && d.days !== "0") {
      if (!inRange(d.minutes, 5, 300)) out.push("Escribe cuántos minutos dura cada sesión, por ejemplo 60.");
      if (!d.intensity) out.push("Elige la intensidad.");
    }
  } else if (step === 3 && !d.goal) out.push("Elige tu objetivo.");
  return out;
}

/** Lo que recibe la RPC save_intake (ya comprobado con intakeErrors). */
export function intakePayload(d: IntakeDraft, prefs: Record<string, string>) {
  const rest = d.days === "0";
  return {
    sex: d.sex, height_cm: parseNum(d.height), job: d.job, steps: parseNum(d.steps, 0),
    training_days: Number(d.days), session_min: rest ? 0 : parseNum(d.minutes, 0),
    intensity: rest ? "baja" : d.intensity, goal: d.goal,
    ...Object.fromEntries(PREFS.map((p) => [p.key, (prefs[p.key] ?? "").trim().slice(0, PREF_MAX)])),
  };
}

// ---------- Cálculo, ajustes y planificación (solo la coach) ----------

export type Calc = {
  id: string; created_at: string; sex: Sex; age: number; height_cm: number; weight_kg: number;
  steps: number; job: Job; training_days: number; session_min: number; intensity: Intensity;
  goal: NeedGoal; goal_pct: number; steps_level: number; activity_level: number; factor: number;
  protein_gkg: number; fat_gkg: number; bmr: number; tdee: number;
  kcal: number; protein_g: number; fat_g: number; carbs_g: number;
};
export type Params = {
  activity_level: number | null; goal: NeedGoal | null; goal_pct: number | null; pct_goal: NeedGoal | null;
  protein_gkg: number | null; fat_gkg: number | null;
};
export type Target = {
  kcal: number; protein_g: number; fat_g: number; carbs_g: number;
  source: "calculo" | "manual"; calc_id: string | null; updated_at: string;
};
export const NO_PARAMS: Params = { activity_level: null, goal: null, goal_pct: null, pct_goal: null, protein_gkg: null, fat_gkg: null };

/** Columnas numéricas de nutrition_config, con el texto de cada campo. */
export const CONFIG_GROUPS: { title: string; note?: string; fields: { key: string; label: string }[]; cols: 2 | 3 }[] = [
  { title: "Pasos al día", cols: 3, note: "Menos del primero: Sedentaria. Hasta el segundo: Ligera. Hasta el tercero: Moderada. Más: Alta.", fields: [
    { key: "steps_1", label: "Ligera desde" }, { key: "steps_2", label: "Ligera hasta" }, { key: "steps_3", label: "Moderada hasta" }] },
  { title: "Factor de actividad", cols: 2, note: "Multiplica la TMB e incluye el entreno. Con coma: 1,375.", fields: LEVELS.map((l, i) => ({ key: `factor_${i + 1}`, label: l })) },
  ...([["Pérdida de grasa", "loss"], ["Mantenimiento", "keep"], ["Ganancia muscular", "gain"], ["Recomposición", "recomp"]] as const).map(([t, k]) => ({
    title: `${t} (% sobre el GET)`, cols: 3 as const, fields: rangeFields(k) })),
  { title: "Proteína (g por kg)", cols: 3, fields: rangeFields("protein") },
  { title: "Grasa (g por kg)", cols: 3, fields: rangeFields("fat") },
  { title: "Hidratos", cols: 2, fields: [{ key: "carbs_low", label: "Avisar por debajo de (g)" }] },
  { title: "Fórmula de la TMB (Mifflin-St Jeor)", cols: 3, note: "kg × peso + cm × altura − años × edad + el valor de cada sexo.", fields: [
    { key: "bmr_kg", label: "Por kg" }, { key: "bmr_cm", label: "Por cm" }, { key: "bmr_age", label: "Por año" },
    { key: "bmr_male", label: "Hombre" }, { key: "bmr_female", label: "Mujer" }] },
];
function rangeFields(k: string) {
  return [{ key: `${k}_min`, label: "Mínimo" }, { key: `${k}_def`, label: "Por defecto" }, { key: `${k}_max`, label: "Máximo" }];
}
export type Config = Record<string, number>;
export const CONFIG_KEYS = CONFIG_GROUPS.flatMap((g) => g.fields.map((f) => f.key));

/** Como parseNum, pero admite signo: "-7,5", "−20", "+10". */
export function parseSigned(raw: string, decimals = 1): number | null {
  const s = raw.trim().replace(/^−/, "-");
  const n = parseNum(s.replace(/^[-+]\s*/, ""), decimals);
  return n ? (s.startsWith("-") ? -n : n) : n;
}

/** Decimales de cada campo, como las columnas de la base. */
const decimalsOf = (key: string) =>
  /^(steps|carbs)_/.test(key) ? 0 : /^(factor_|bmr_(kg|cm|age))/.test(key) ? 3 : /^(protein|fat)_/.test(key) ? 2 : 1;

/** Lee toda la configuración; devuelve los valores o el primer fallo. */
export function readConfig(text: Record<string, string>): { values: Config } | { error: string } {
  const v: Config = {};
  for (const g of CONFIG_GROUPS) for (const f of g.fields) {
    const n = parseSigned(text[f.key] ?? "", decimalsOf(f.key));
    if (n == null || Number.isNaN(n)) return { error: `Revisa «${g.title}: ${f.label}».` };
    v[f.key] = n;
  }
  if (!(v.steps_1 > 0 && v.steps_1 < v.steps_2 && v.steps_2 < v.steps_3)) return { error: "Los pasos tienen que ir de menos a más." };
  for (let i = 1; i <= 4; i++) if (v[`factor_${i}`] < 1 || v[`factor_${i}`] > 3) {
    return { error: "Los factores van de 1 a 3. Escríbelos con coma: 1,375." };
  }
  for (const k of ["loss", "keep", "gain", "recomp", "protein", "fat"]) {
    const [a, d, b] = [v[`${k}_min`], v[`${k}_def`], v[`${k}_max`]];
    const title = CONFIG_GROUPS.find((g) => g.fields[0].key === `${k}_min`)!.title;
    if (!(a <= d && d <= b)) return { error: `${title}: el valor por defecto tiene que estar entre el mínimo y el máximo.` };
    const gkg = k === "protein" || k === "fat";
    if (gkg ? a < 0 || b > 5 : a < -60 || b > 60) return { error: `${title}: ${gkg ? "entre 0 y 5" : "entre −60 y 60"}.` };
  }
  return { values: v };
}

const GOAL_KEY: Record<NeedGoal, string> = { perdida: "loss", mantenimiento: "keep", ganancia: "gain", recomposicion: "recomp" };
export const goalRange = (c: Config, g: NeedGoal) => rangeOf(c, GOAL_KEY[g]);
export const rangeOf = (c: Config, k: string) => ({ min: c[`${k}_min`], def: c[`${k}_def`], max: c[`${k}_max`] });

/** Avisos para la coach sobre el cálculo vigente. */
export function calcWarnings(c: Calc, carbsLow: number): string[] {
  const out: string[] = [];
  const level = LEVELS[c.activity_level - 1];
  if (c.job === "fisico" && c.activity_level <= 2) out.push(`Trabajo físico, pero nivel ${level}: puede que gaste más de lo calculado.`);
  if (c.job === "activo" && c.activity_level === 1) out.push("Trabajo activo, pero nivel Sedentaria: confirma sus pasos.");
  if (c.job === "sentado" && c.activity_level === 4) out.push("Trabajo sentado, pero nivel Alta: confirma sus pasos.");
  if (c.training_days >= 4 && c.activity_level === 1) {
    out.push(`Entrena ${c.training_days} días por semana, pero nivel Sedentaria: el factor ya incluye el entreno.`);
  }
  if (c.carbs_g < 0) out.push("Los hidratos salen negativos: la proteína y la grasa ya superan las kcal.");
  else if (c.carbs_g < carbsLow) out.push(`Hidratos muy bajos: ${c.carbs_g} g.`);
  if (c.age < 18) out.push("Es menor de 18 años: la fórmula es para personas adultas.");
  return out;
}

/** ¿Ha cambiado el cálculo desde que la coach decidió o revisó la planificación? */
export function calcChanged(t: Pick<Target, "calc_id"> | null, calcs: Pick<Calc, "id" | "kcal" | "protein_g" | "fat_g" | "carbs_g">[]): boolean {
  const now = calcs[0];
  if (!t || !now || t.calc_id === now.id) return false;
  const then = calcs.find((c) => c.id === t.calc_id);
  // cambió algún dato, pero salen las mismas cifras: no hay nada que revisar
  return !then || (["kcal", "protein_g", "fat_g", "carbs_g"] as const).some((k) => then[k] !== now[k]);
}

/** kcal que suman unos macros. */
export const kcalOf = (p: number, g: number, c: number): number => Math.round(p * 4 + g * 9 + c * 4);
