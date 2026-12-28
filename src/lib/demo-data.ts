// Datos de demostración. Cuando NEXT_PUBLIC_SUPABASE_URL esté configurado,
// las pantallas leerán de Supabase; mientras tanto, la app es 100% navegable.

import type { Measurement } from "@/lib/measurements";
import type { Recipe, RecipeCategory } from "@/lib/recipes";
import type { FoodIngredient, Ingredient } from "@/lib/ingredientText"; // sin lib/ingredients: esto lo cargan las pantallas de la clienta
import type { FoodUse, SavedFood } from "@/lib/foods";
import type { PlanSummary } from "@/lib/mealPlans";
import type { ReviewRow } from "@/lib/reviews";
import { toDay, type LoadLog } from "@/lib/progress";

const demoFood = (food_id: string, name: string, qty: number, kcal100: number, protein100: number, fat100: number, carbs100: number): FoodIngredient =>
  ({ name, qty, unit: "g", food_id, kcal100, protein100, fat100, carbs100 });
const POLLO = (g: number) => demoFood("f1", "Pechuga de pollo", g, 110, 23, 1.5, 0);
const ARROZ = (g: number) => demoFood("f2", "Arroz basmati crudo", g, 350, 8, 0.8, 77.5);

export const demo = {
  client: { name: "Laura", coach: "NEA FITNESS" },

  today: {
    dayLabel: "Semana 2 · Día 1 — Tren inferior",
    exercisesDone: 3,
    exercisesTotal: 7,
    habitsDone: 2,
    habitsTotal: 3,
    kcal: { eaten: 0, target: 1910 },
  },

  habits: [
    { id: "h1", title: "10.000 pasos", done: true },
    { id: "h2", title: "2 L de agua", done: true },
    { id: "h3", title: "Dormir 7 h+", done: false },
  ],

  program: {
    title: "Programa personalizado",
    weeks: [1, 2, 3, 4],
    currentWeek: 2,
    days: [1, 2, 3],
    currentDay: 1,
  },

  exercises: [
    { id: "e1", rest: null, name: "Calentamiento tren inferior", muscle: "Movilidad", scheme: "8 min", type: "Calentamiento", done: true, video: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" },
    { id: "e2", rest: 90, name: "Prensa", muscle: "Cuádriceps", scheme: "8/8/6", type: "Serie normal", done: true, note: "Pies a la anchura de la cadera y baja hasta 90°. Si notas la lumbar, reduce el recorrido.", video: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" },
    { id: "e3", rest: 90, name: "Zancadas (multipower)", muscle: "Cuádriceps", scheme: "8/8/6", type: "Serie normal", done: true, video: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" },
    { id: "e4", rest: 60, name: "Curl femoral (tumbado)", muscle: "Isquiotibial", scheme: "8/8/6", type: "Serie normal", done: false, video: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" },
    { id: "e5", rest: 60, name: "Curl femoral (de pie)", muscle: "Isquiotibial", scheme: "8/8/6", type: "Serie normal", done: false, video: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" },
    { id: "e6", rest: 90, name: "Búlgaras", muscle: "Glúteos", scheme: "8/8/6", type: "Serie normal", done: false, video: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" },
    { id: "e7", rest: null, name: "Cardio suave", muscle: "Cardio", scheme: "15 min", type: "Cardio", done: false, video: "" },
  ],

  lastLogs: {
    e2: { pr: 120, sets: [{ reps: 8, kg: 110 }, { reps: 8, kg: 110 }, { reps: 6, kg: 115 }] },
    e4: { pr: 45, sets: [{ reps: 8, kg: 40 }, { reps: 8, kg: 40 }, { reps: 6, kg: 42.5 }] },
  } as Record<string, { pr: number; sets: { reps: number; kg: number }[] }>,

  progress: {
    weightStart: 78.4,
    weightNow: 71.2,
    weightSeries: [78.4, 77.9, 77.1, 76.2, 75.5, 74.9, 74.1, 73.6, 72.8, 72.1, 71.6, 71.2],
    waistStart: 88,
    waistNow: 79,
    photos: { before: "oct. 2025", after: "jul. 2026" },
  },

  checkin: { pendingWeek: "Semana del 10 de agosto" },

  mealDay: {
    day: 1,
    macros: { protein: 114, fat: 61, carbs: 209, kcal: 1910 },
    meals: [
      { slot: "Desayuno", name: "Tostada de jamón serrano y tomate", kcal: 492, protein: 35,
        ingredients: ["- 60 g pan integral", "- 40 g jamón serrano", "- 1 tomate rallado", "- 5 ml aceite de oliva"],
        instructions: "Tuesta el pan, unta el tomate y añade el jamón y un hilo de aceite.",
        photo_url: "/demo/plato-tostada.svg" },
      // hecha con alimentos: sus macros son la suma
      { slot: "Almuerzo", name: "Pechuga de pollo con arroz basmati", kcal: 410, protein: 40.1, fat: 2.9, carbs: 54.3,
        ingredients: [POLLO(150), ARROZ(70)] as Ingredient[], instructions: null, photo_url: null },
      { slot: "Snack", name: "Queso fresco batido, fruta y frutos secos", kcal: 486, protein: 34,
        ingredients: ["150 g queso fresco batido", "1 plátano", "20 g nueces"], instructions: null, photo_url: null },
      { slot: "Cena", name: "Ensalada de lentejas, remolacha, atún y feta", kcal: 486, protein: 34,
        ingredients: ["200 g lentejas cocidas", "100 g remolacha cocida", "1 lata de atún al natural", "30 g queso feta"],
        instructions: null, photo_url: "/demo/plato-ensalada.svg" },
    ],
  },

  // Solo para el modo demo: en la app real las FAQs las escribe la entrenadora.
  faqs: [
    { id: "f1", question: "¿Qué hago si no puedo entrenar el día que me toca?",
      answer: "No pasa nada: haz la sesión al día siguiente y sigue el orden del programa. Si te pasa a menudo, escríbeme por el chat y lo ajustamos." },
    { id: "f2", question: "¿Cuánto tengo que descansar entre series?",
      answer: "Lo verás en cada ejercicio, junto a las series. Al marcar una serie con ✓ arranca el temporizador de descanso." },
    { id: "f3", question: "¿Cuándo hago el check-in semanal?",
      answer: "Una vez por semana, mejor siempre el mismo día. Te responderé en tu ficha de check-in." },
  ],

  suggestions: [
    { id: "s1", client_id: "demo", kind: "idea" as const, body: "Estaría bien poder ver el vídeo del ejercicio a pantalla completa.",
      screen: "Detalle de ejercicio", status: "hecha" as const, coach_reply: "¡Hecho! Pulsa el botón de pantalla completa del vídeo.",
      created_at: "2026-10-20T10:00:00Z" },
  ],
};

export const isDemo = !process.env.NEXT_PUBLIC_SUPABASE_URL;

/** Fecha de hace n días, como YYYY-MM-DD (las series de demo terminan siempre "ahora"). */
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return toDay(d); };

/** Mediciones de demo: una cada 15 días durante ~6 meses, la última hace 2 días. */
export function demoMeasurements(): Measurement[] {
  const w = demo.progress.weightSeries;
  const waist = [88, 87.5, 86.5, 86, 85, 84, 83.5, 82.5, 81.5, 80.5, 80, 79];
  const hip = [102, 101.5, 101, 100.5, 100, 99, 98.5, 98, 97.5, 97, 96.5, 96];
  return w.map((kg, i) => ({
    id: `m${i}`, measured_at: daysAgo(2 + (w.length - 1 - i) * 15), note: null,
    weight_kg: kg, waist_cm: waist[i], hip_cm: hip[i],
    // bíceps izquierdo y derecho, tomados de vez en cuando (desde la 0019)
    biceps_l_cm: i % 3 === 0 && i >= 6 ? 30.5 - (i - 6) * 0.1 : null,
    biceps_r_cm: i % 3 === 0 && i >= 6 ? 31 - (i - 6) * 0.1 : null,
    // legado: brazo sin lado en las mediciones antiguas
    arm_cm: i % 3 === 0 && i < 6 ? 31 - i * 0.1 : null,
    chest_cm: null, shoulders_cm: null, thigh_cm: null, calf_cm: null, neck_cm: null, legs_cm: null,
    thigh_l_cm: null, thigh_r_cm: null, calf_l_cm: null, calf_r_cm: null,
  }));
}

/** Registros de entreno de demo: kg máximo por sesión, una sesión por semana. */
export function demoLoadLogs(): LoadLog[] {
  const series: Record<string, number[]> = {
    "Prensa": [90, 95, 95, 100, 105, 105, 110, 115, 115, 120],
    "Sentadilla (barra)": [45, 47.5, 50, 50, 52.5, 55, 57.5, 60, 62.5],
    "Peso muerto": [60, 65, 65, 70, 75, 80, 80, 85],
    "Curl femoral (tumbado)": [35, 37.5, 40, 40, 42.5, 45],
    "Cardio suave": [0, 0, 0], // sin peso: no sale en las cargas
  };
  return Object.entries(series).flatMap(([name, kgs]) =>
    kgs.map((kg, i) => ({
      name, performed_at: daysAgo(1 + (kgs.length - 1 - i) * 7),
      sets: [{ reps: 8, kg: kg > 0 ? kg - 5 : 0 }, { reps: 8, kg: kg > 0 ? kg - 2.5 : 0 }, { reps: 6, kg }],
    })));
}

/**
 * Biblioteca de ejercicios de la entrenadora en demo (guía de ejercicios):
 * los del programa de ejemplo más algunos de otros grupos.
 */
export function demoLibrary(): { id: string; name: string; muscle_group: string; video_url: string | null }[] {
  const fromProgram = demo.exercises.map((e) => ({
    id: e.id, name: e.name, muscle_group: e.muscle, video_url: e.video || null,
  }));
  const extra = [
    ["l1", "Hip thrust", "Glúteos", true], ["l2", "Peso muerto rumano", "Isquiotibial", true],
    ["l3", "Elevación de talones", "Gemelos", false], ["l4", "Press de banca", "Pecho", true],
    ["l5", "Remo con mancuerna", "Espalda", true], ["l6", "Press militar", "Hombros", false],
    ["l7", "Curl de bíceps", "Bíceps", false], ["l8", "Fondos en banco", "Tríceps", false],
    ["l9", "Plancha", "Core", true], ["l10", "Sentadilla goblet", "Cuádriceps", true],
  ] as const;
  return [...fromProgram, ...extra.map(([id, name, muscle_group, v]) => ({
    id, name, muscle_group, video_url: v ? "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" : null,
  }))].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/**
 * Biblioteca de recetas de demo (panel de la coach): dos categorías y cuatro
 * recetas. Las fotos son ilustraciones propias en public/demo/.
 */
export function demoRecipeLibrary(): { categories: RecipeCategory[]; recipes: Recipe[] } {
  return {
    categories: [
      { id: "rc1", name: "Desayunos 300 kcal", position: 1 },
      { id: "rc2", name: "Comidas 500 kcal", position: 2 },
    ],
    recipes: [
      { id: "r1", category_id: "rc1", servings: 1, name: "Tostada de jamón serrano y tomate",
        kcal: 310, protein_g: 18, fat_g: 9.5, carbs_g: 38,
        ingredients: ["- 60 g pan integral", "- 40 g jamón serrano", "- 1 tomate rallado", "- 5 ml aceite de oliva"],
        instructions: "Tuesta el pan, unta el tomate y añade el jamón y un hilo de aceite.",
        photo_url: "/demo/plato-tostada.svg" },
      { id: "r2", category_id: "rc1", servings: 1, name: "Yogur griego con fruta y avena",
        kcal: 295, protein_g: 21, fat_g: 6, carbs_g: 39.5,
        ingredients: ["200 g yogur griego 0 %", "30 g copos de avena", "100 g frutos rojos"],
        instructions: null, photo_url: null },
      { id: "r4", category_id: "rc2", servings: 2, name: "Pollo con arroz",
        kcal: 410, protein_g: 40.1, fat_g: 2.9, carbs_g: 54.3, ingredients: [POLLO(300), ARROZ(140)], instructions: "Cuece el arroz y haz el pollo a la plancha.", photo_url: null },
      { id: "r3", category_id: "rc2", servings: 1, name: "Ensalada de lentejas, atún y feta",
        kcal: 486, protein_g: 34, fat_g: 14, carbs_g: 52,
        ingredients: ["200 g lentejas cocidas", "100 g remolacha cocida", "1 lata de atún al natural", "30 g queso feta"],
        instructions: "Mezcla todo y aliña con limón, sal y pimienta.",
        photo_url: "/demo/plato-ensalada.svg" },
    ],
  };
}

/**
 * Planes de comida de demo (panel de la coach): una plantilla y el plan
 * activo de la clienta de ejemplo. El editor de demo abre siempre el plan
 * de ejemplo (`/coach/nutricion/demo`).
 */
export const DEMO_CLIENTS = [{ id: "demo-client", full_name: "Laura" }];
/** Plantilla de entreno de demo (Plantillas). */
export const DEMO_PROGRAM_TEMPLATES = [
  { id: "demo-prog", title: "Fuerza · 3 días", weeks: 4, days_per_week: 3, created_at: "2026-11-02T10:00:00Z" },
];
export function demoMealPlans(): PlanSummary[] {
  return [
    { id: "demo-tpl", title: "Definición · 1.500 kcal", client_id: null, goal: "definicion",
      kcal_target: 1500, weeks: 2, is_active: false, created_at: "2026-11-02T10:00:00Z" },
    { id: "demo", title: "Plan de ejemplo", client_id: "demo-client", goal: "mantenimiento",
      kcal_target: 1910, weeks: 1, is_active: true, created_at: "2026-11-20T10:00:00Z" },
  ];
}

/**
 * Revisiones de demo (0023): Laura al día (su última medición de demo es
 * de hace 2 días, cada 14), Marta con 3 días de retraso y Sofía sin
 * medidas iniciales (alta hace 2 días). Laura es la clienta de la demo.
 */
export function demoReviews(): ReviewRow[] {
  const ago = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString(); };
  const last = demoMeasurements().at(-1)!.measured_at;
  return [
    { client_id: "demo-client", full_name: "Laura", review_every_days: 14, last_review: last, created_at: ago(200) },
    { client_id: "demo-c2", full_name: "Marta", review_every_days: 14, last_review: daysAgo(17), created_at: ago(90) },
    { client_id: "demo-c3", full_name: "Sofía", review_every_days: 7, last_review: null, created_at: ago(2) },
  ];
}

/** Alimentos e historial de ejemplo (valores orientativos de etiqueta, por 100 g). */
export function demoFoods(): { foods: SavedFood[]; history: FoodUse[] } {
  const food = (id: string, source: SavedFood["source"], name: string, brand: string | null,
    kcal: number, protein_g: number, fat_g: number, carbs_g: number, source_ref: string | null = null): SavedFood =>
    ({ id, coach_id: null, source, source_ref, name, brand, kcal, protein_g, fat_g, carbs_g });
  const foods = [
    food("f1", "propio", "Pechuga de pollo", null, 110, 23, 1.5, 0),
    food("f2", "propio", "Arroz basmati crudo", null, 350, 8, 0.8, 77.5),
    food("f3", "off", "Copos de avena", "Marca de ejemplo", 370, 13.2, 6.7, 59.5, "20000004"),
    food("f4", "off", "Yogur griego 0 %", "Marca de ejemplo", 57, 10, 0.2, 3.8, "20000011"),
    food("f5", "bls", "Lentejas cocidas", null, 119, 9.1, 0.7, 15.5, "H730132"),
  ];
  const uses: [number, number][] = [[2, 40], [0, 150], [3, 125]];
  return {
    foods,
    history: uses.map(([i, grams], k) => ({
      food: foods[i], grams, last_used_at: new Date(Date.now() - (k + 1) * 3600000).toISOString(),
    })),
  };
}
