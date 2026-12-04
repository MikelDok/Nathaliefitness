// Revisiones periódicas (pesaje, medidas y fotos), 0023.
// Reglas:
//  · cada clienta tiene una frecuencia (profiles.review_every_days: 7, 14,
//    21 o 28 días; 14 por defecto). Solo la cambia su coach, con la RPC
//    set_review_frequency;
//  · la revisión cuenta como hecha cuando la clienta guarda una medición
//    con al menos un valor (peso o cualquier medida). Una fila solo con
//    nota no cuenta. Las fotos se recuerdan, pero no son obligatorias;
//  · próxima revisión = última medición + frecuencia. Le toca si hoy ≥ esa
//    fecha. Sin ninguna medición, le toca desde el primer día ("Registra
//    tus medidas iniciales"), contando el retraso desde su alta;
//  · todo en días locales (src/lib/dates), nunca new Date("YYYY-MM-DD").

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, localDay, parseLocalDay } from "@/lib/dates";

export const REVIEW_OPTIONS = [7, 14, 21, 28] as const;
export const DEFAULT_REVIEW_DAYS = 14;

/** Una fila de la RPC review_overview (la RLS decide qué filas ve cada una). */
export type ReviewRow = {
  client_id: string;
  full_name: string;
  review_every_days: number;
  /** "YYYY-MM-DD" de la última medición con algún valor, o null */
  last_review: string | null;
  /** alta de la clienta (timestamptz) */
  created_at: string;
};

export type ReviewStatus = {
  /** nunca ha registrado medidas */
  first: boolean;
  /** "YYYY-MM-DD" de la próxima revisión (la de hoy si nunca ha medido) */
  next: string;
  /** hoy ≥ próxima: le toca */
  due: boolean;
  /** días de retraso: 0 = toca hoy; negativo = faltan días */
  overdue: number;
};

/** Días de calendario entre dos "YYYY-MM-DD" (b − a). Redondea: inmune al cambio de hora. */
export function daysBetween(a: string, b: string): number {
  return Math.round((parseLocalDay(b).getTime() - parseLocalDay(a).getTime()) / 86_400_000);
}

/**
 * Estado de la revisión de una clienta.
 * @param last  última medición con algún valor ("YYYY-MM-DD") o null
 * @param every frecuencia en días
 * @param since alta de la clienta ("YYYY-MM-DD"): sin mediciones, el retraso se cuenta desde ahí
 * @param today hoy ("YYYY-MM-DD", local)
 */
export function reviewStatus(last: string | null, every: number, since: string | null = null, today = localDay()): ReviewStatus {
  if (!last) {
    const from = since && since < today ? since : today;
    return { first: true, next: from, due: true, overdue: daysBetween(from, today) };
  }
  const next = localDay(addDays(parseLocalDay(last), every || DEFAULT_REVIEW_DAYS));
  const overdue = daysBetween(next, today);
  return { first: false, next, due: overdue >= 0, overdue };
}

/** Estado a partir de una fila de review_overview. */
export function statusOf(r: ReviewRow, today = localDay()): ReviewStatus {
  return reviewStatus(r.last_review, r.review_every_days, localDay(new Date(r.created_at)), today);
}

/** "lunes 15 dic" */
export function fmtReviewDay(day: string): string {
  const d = parseLocalDay(day);
  const weekday = d.toLocaleDateString("es-ES", { weekday: "long" });
  const month = d.toLocaleDateString("es-ES", { month: "short" }).replace(".", "");
  return `${weekday} ${d.getDate()} ${month}`;
}

/** "toca hoy", "1 día de retraso", "5 días de retraso" (para la coach). */
export function overdueLabel(s: ReviewStatus): string {
  const n = Math.max(0, s.overdue);
  const late = n === 0 ? "toca hoy" : `${n} ${n === 1 ? "día" : "días"} de retraso`;
  return s.first ? `medidas iniciales · ${late}` : late;
}

/** Filas de review_overview: la clienta recibe la suya; la coach, las de sus clientas. */
export async function loadReviews(sb: SupabaseClient, clientId?: string): Promise<ReviewRow[] | null> {
  let q = sb.rpc("review_overview");
  if (clientId) q = q.eq("client_id", clientId);
  const { data, error } = await q;
  if (error) { console.error("[Revisiones]", error); return null; }
  return (data as ReviewRow[]) || [];
}

/** Cambia la frecuencia de una clienta (solo su coach; la RPC lo comprueba). */
export async function setReviewFrequency(sb: SupabaseClient, clientId: string, days: number): Promise<boolean> {
  const { error } = await sb.rpc("set_review_frequency", { p_client_id: clientId, p_days: days });
  if (error) console.error("[Revisiones]", error);
  return !error;
}
