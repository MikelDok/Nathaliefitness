// Planes de comida: plantillas, objetivo y plan activo (0021).
// Reglas: una plantilla es un plan sin clienta (client_id null) y nunca
// está activa; cada clienta tiene como mucho un plan activo, que es el
// único que ve. Asignar o duplicar COPIA el plan con sus comidas (RPC
// duplicate_meal_plan): cambiar el original no toca la copia. Una copia
// para una clienta se activa sola si ella no tiene ninguno activo; si no,
// queda "en preparación" hasta pulsar Activar.

import { deleteRow } from "@/lib/deleteRow";
import type { SupabaseClient } from "@supabase/supabase-js";
import { removePhotoIfUnused } from "@/lib/recipes";

export type Goal = "volumen" | "definicion" | "mantenimiento";
export const GOALS: { value: Goal; label: string }[] = [
  { value: "volumen", label: "Volumen" },
  { value: "definicion", label: "Definición" },
  { value: "mantenimiento", label: "Mantenimiento" },
];
export const goalLabel = (g: string | null) => GOALS.find((x) => x.value === g)?.label ?? null;

export type PlanSummary = {
  id: string; title: string; client_id: string | null; goal: Goal | null;
  kcal_target: number | null; weeks: number; is_active: boolean; created_at: string;
};
export const PLAN_SELECT = "id,title,client_id,goal,kcal_target,weeks,is_active,created_at";

/** Rangos de kcal para filtrar plantillas (desde incluido, hasta excluido). */
export const KCAL_RANGES = [
  { key: "lt1500", label: "Menos de 1.500", min: 0, max: 1500 },
  { key: "1500", label: "1.500–1.999", min: 1500, max: 2000 },
  { key: "2000", label: "2.000–2.499", min: 2000, max: 2500 },
  { key: "2500", label: "2.500 o más", min: 2500, max: Infinity },
] as const;

/** Filtra por objetivo y rango de kcal ("" = todos). Sin kcal no entra en ningún rango. */
export function filterPlans<T extends Pick<PlanSummary, "goal" | "kcal_target">>(plans: T[], goal: string, range: string): T[] {
  const r = KCAL_RANGES.find((x) => x.key === range);
  return plans.filter((p) => {
    if (goal && p.goal !== goal) return false;
    if (r) {
      if (p.kcal_target == null) return false;
      const k = Number(p.kcal_target);
      if (k < r.min || k >= r.max) return false;
    }
    return true;
  });
}

/**
 * Copia un plan con todas sus comidas, como plantilla (clientId null) o
 * para una clienta. Devuelve el id nuevo y si ha quedado activo.
 */
export async function copyPlan(sb: SupabaseClient, planId: string, clientId: string | null, title: string):
  Promise<{ id: string; active: boolean } | { error: string }> {
  const { data, error } = await sb.rpc("duplicate_meal_plan", {
    p_plan_id: planId, p_client_id: clientId, p_title: title.trim(),
  });
  if (error || !data) {
    console.error("[Planes]", error);
    return { error: "No se pudo copiar el plan." };
  }
  const id = data as string;
  const { data: np } = await sb.from("meal_plans").select("is_active").eq("id", id).maybeSingle();
  return { id, active: !!np?.is_active };
}

/** Marca un plan como el activo de su clienta (la RPC desactiva el anterior). */
export async function activatePlan(sb: SupabaseClient, planId: string): Promise<boolean> {
  const { error } = await sb.rpc("set_active_meal_plan", { p_plan_id: planId });
  if (error) console.error("[Planes]", error);
  return !error;
}

/**
 * Borra un plan (sus comidas, en cascada). Después intenta borrar las
 * fotos de esas comidas: la policy de la 0020 solo borra las que ya no usa
 * ninguna otra comida ni receta. Devuelve null o el motivo por el que no se borró.
 */
export async function deletePlan(sb: SupabaseClient, planId: string): Promise<string | null> {
  const { data: ms } = await sb.from("meals").select("photo_url").eq("meal_plan_id", planId);
  const failed = await deleteRow(sb, "meal_plans", planId);
  if (failed) return failed;
  const urls = [...new Set(((ms as { photo_url: string | null }[]) || []).map((m) => m.photo_url).filter(Boolean))];
  await Promise.all(urls.map((u) => removePhotoIfUnused(sb, u)));
  return null;
}
