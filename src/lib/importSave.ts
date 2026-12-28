// Guarda lo importado (src/lib/importPlan.ts) como programa y plan de
// comidas normales, editables como cualquier otro. Siempre se crea la
// plantilla y, si se elige una clienta, además su copia. Si algo falla a
// mitad, borra lo que haya creado: o entra todo o no entra nada.

import { deleteRow } from "@/lib/deleteRow";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ParsedMeal } from "@/lib/importPlan";

/** Ejercicio ya revisado: uno de la biblioteca (`exerciseId`) o uno nuevo. */
export type ImportRow = {
  day: number; position: number;
  exerciseId: string | null; name: string; muscle: string;
  scheme: string; rest: number | null; note: string | null;
};
export type ImportInput = {
  coachId: string;
  /** null = solo las plantillas; si no, además una copia para ella */
  clientId: string | null;
  /** que la clienta vea ya su copia, en lugar de los que tenga activos */
  activate: boolean;
  program: { title: string; weeks: number; days: number; notes: string; rows: ImportRow[] } | null;
  mealPlan: { title: string; weeks: number; notes: string; slots: string[]; meals: ParsedMeal[] } | null;
};
export type ImportResult =
  /** ids de la copia de la clienta o, si no hay clienta, de la plantilla */
  | { ok: true; programId: string | null; mealPlanId: string | null; warnings: string[] }
  | { ok: false; error: string };

/** Clave de un ejercicio nuevo: el mismo en dos días se crea una sola vez. */
const newKey = (r: Pick<ImportRow, "name">) => r.name.trim().toLowerCase();

export async function saveImport(sb: SupabaseClient, input: ImportInput): Promise<ImportResult> {
  const { coachId, clientId, activate, program, mealPlan } = input;
  const warnings: string[] = [];
  const created = { exercises: [] as string[], programs: [] as string[], mealPlans: [] as string[] };
  // primero la plantilla; la última es la que se abre al terminar
  const targets = clientId ? [null, clientId] : [null];

  async function undo(step: string, error: unknown): Promise<ImportResult> {
    console.error(`[Importar] ${step}`, error);
    const failed: boolean[] = [];
    // sus ejercicios y comidas caen en cascada
    for (const id of created.programs) failed.push(!!(await deleteRow(sb, "programs", id)));
    for (const id of created.mealPlans) failed.push(!!(await deleteRow(sb, "meal_plans", id)));
    if (created.exercises.length) {
      const { data } = await sb.from("exercises").delete().in("id", created.exercises).select("id");
      failed.push(data?.length !== created.exercises.length);
    }
    return {
      ok: false,
      error: failed.some(Boolean)
        ? `No se pudo ${step} y ha quedado algo a medias: revisa Programas y Nutrición antes de repetirlo.`
        : `No se pudo ${step}. No se ha guardado nada; inténtalo de nuevo.`,
    };
  }

  if (program) {
    const fresh = new Map<string, ImportRow>();
    for (const r of program.rows) if (!r.exerciseId && !fresh.has(newKey(r))) fresh.set(newKey(r), r);
    const ids = new Map<string, string>();
    if (fresh.size) {
      const { data, error } = await sb.from("exercises")
        .insert([...fresh.values()].map((r) => ({ coach_id: coachId, name: r.name.trim(), muscle_group: r.muscle })))
        .select("id,name");
      if (error || !data) return undo("crear los ejercicios nuevos", error);
      for (const e of data as { id: string; name: string }[]) { ids.set(newKey(e), e.id); created.exercises.push(e.id); }
    }

    for (const target of targets) {
      const { data: p, error } = await sb.from("programs").insert({
        coach_id: coachId, client_id: target, is_template: !target,
        title: program.title.trim(), weeks: program.weeks, days_per_week: program.days,
        notes: program.notes.trim() || null,
      }).select("id").single();
      if (error || !p) return undo("crear el programa", error);
      const programId = p.id as string;
      created.programs.push(programId);

      // el documento trae una semana: se repite en todas las del programa
      const rows = Array.from({ length: program.weeks }, (_, w) => program.rows.map((r) => ({
        program_id: programId, exercise_id: r.exerciseId ?? ids.get(newKey(r)),
        week: w + 1, day: r.day, position: r.position,
        set_scheme: r.scheme, set_type: "normal", rest_seconds: r.rest, coach_notes: r.note,
      }))).flat();
      const { error: e2 } = await sb.from("program_exercises").insert(rows);
      if (e2) return undo("guardar los ejercicios del programa", e2);
    }
  }

  if (mealPlan) {
    for (const target of targets) {
      const { data: p, error } = await sb.from("meal_plans").insert({
        coach_id: coachId, client_id: target, title: mealPlan.title.trim(), weeks: mealPlan.weeks,
      }).select("id").single();
      if (error || !p) return undo("crear el plan de comidas", error);
      const planId = p.id as string;
      created.mealPlans.push(planId);

      const { error: e2 } = await sb.from("meals").insert(mealPlan.meals.map((m) => ({
        meal_plan_id: planId, week: m.week, day: m.day, slot: mealPlan.slots[m.row] ?? "Comida",
        name: m.name, ingredients: m.ingredients, instructions: m.instructions,
      })));
      if (e2) return undo("guardar las comidas", e2);
    }

    if (mealPlan.notes.trim()) {
      const { error: e3 } = await sb.from("meal_plans").update({ notes: mealPlan.notes.trim() }).in("id", created.mealPlans);
      if (e3) {
        console.error("[Importar] indicaciones", e3);
        warnings.push("Las indicaciones de nutrición no se han guardado (¿falta la migración 0027?).");
      }
    }
  }

  const programId = created.programs.at(-1) ?? null, mealPlanId = created.mealPlans.at(-1) ?? null;
  // al final, con todo dentro: no se sustituye lo que ve por un plan a medias
  if (clientId && activate) {
    if (programId) {
      const { error } = await sb.rpc("set_active_program", { p_program_id: programId });
      if (error) { console.error("[Importar]", error); warnings.push("El programa está guardado, pero no se pudo activar: hazlo desde Programas."); }
    }
    if (mealPlanId) {
      const { error } = await sb.rpc("set_active_meal_plan", { p_plan_id: mealPlanId });
      if (error) { console.error("[Importar]", error); warnings.push("El plan de comidas está guardado, pero no se pudo activar: hazlo desde Nutrición."); }
    }
  }
  return { ok: true, programId, mealPlanId, warnings };
}
