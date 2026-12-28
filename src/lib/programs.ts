// Programas de entreno: copiar, activar y sus plantillas. Lo mismo que
// src/lib/mealPlans.ts para los planes de comida. Una plantilla es un
// programa sin clienta (is_template); asignar o duplicar COPIA el programa,
// así que cambiar o borrar la plantilla no toca las copias.

import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteRow } from "@/lib/deleteRow";

const PAGE = 1000; // tope de filas por consulta de la API

/** Copia un programa con todos sus ejercicios, como plantilla (clientId null) o para una clienta. O entero o nada. */
export async function copyProgram(sb: SupabaseClient, programId: string, clientId: string | null, title: string):
  Promise<{ id: string } | { error: string }> {
  const fail = (e: unknown) => { console.error("[Programas]", e); return { error: "No se pudo copiar el programa." }; };

  // primero se lee todo: si algo falla, no se ha creado nada
  const { data: src, error: e1 } = await sb.from("programs")
    .select("coach_id,weeks,days_per_week,notes").eq("id", programId).maybeSingle();
  if (e1 || !src) return fail(e1);
  const rows: Record<string, unknown>[] = [];
  for (;;) {
    const { data, error } = await sb.from("program_exercises")
      .select("exercise_id,week,day,position,set_scheme,set_type,rest_seconds,coach_notes,hidden")
      .eq("program_id", programId).order("id").range(rows.length, rows.length + PAGE - 1);
    if (error || !data) return fail(error);
    rows.push(...data);
    if (data.length < PAGE) break;
  }

  const { data: np, error: e2 } = await sb.from("programs")
    .insert({ ...src, client_id: clientId, is_template: !clientId, title: title.trim() }).select("id").single();
  if (e2 || !np) return fail(e2);
  const id = np.id as string;
  if (rows.length) {
    const { error: e3 } = await sb.from("program_exercises").insert(rows.map((r) => ({ ...r, program_id: id })));
    if (e3) {
      const left = await deleteRow(sb, "programs", id);
      fail(e3);
      return { error: left ? `No se pudo copiar el programa y ha quedado “${title.trim()}” vacío: bórralo.` : "No se pudo copiar el programa. No se ha guardado nada." };
    }
  }
  return { id };
}

/** Marca un programa como el activo de su clienta (la RPC desactiva el anterior, que no se borra). */
export async function activateProgram(sb: SupabaseClient, programId: string): Promise<boolean> {
  const { error } = await sb.rpc("set_active_program", { p_program_id: programId });
  if (error) console.error("[Programas]", error);
  return !error;
}
