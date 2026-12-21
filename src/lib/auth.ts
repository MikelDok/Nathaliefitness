import type { SupabaseClient } from "@supabase/supabase-js";

/** Pantalla de inicio según el rol: la entrenadora va a su panel, la clienta a sus pestañas. */
export async function homePath(sb: SupabaseClient, userId: string): Promise<string> {
  const { data } = await sb.from("profiles").select("role").eq("id", userId).maybeSingle();
  return (data as { role: string } | null)?.role === "coach" ? "/coach" : "/";
}

export const MIN_PASSWORD = 8;

/** "/login?next=…" con la ruta actual: tras entrar, se vuelve aquí (p. ej. al tocar un aviso). */
export function loginPath(): string {
  const here = window.location.pathname + window.location.search;
  return here === "/" || here.startsWith("/login") ? "/login" : `/login?next=${encodeURIComponent(here)}`;
}

/**
 * Destino tras el login: el ?next= si es una ruta propia y de su lado de la
 * app (la coach, del panel; la clienta, fuera de él); si no, su inicio.
 */
export function afterLogin(home: string, next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/login")) return home;
  const coachArea = next === "/coach" || next.startsWith("/coach/");
  return (home === "/coach") === coachArea ? next : home;
}
