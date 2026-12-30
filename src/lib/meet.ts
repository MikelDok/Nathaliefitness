// Videollamadas por Google Meet (0031): enlace fijo de la coach
// (profiles.meet_url) o uno propio de la cita (appointments.meet_url).
// Sin imports: la prueba (scripts/probar-meet.mjs) lo transpila tal cual.

/** Minutos antes de la cita desde los que se ve el botón. */
export const JOIN_BEFORE_MIN = 15;

/** Igual que el check de la base: https, meet.google.com y algo detrás. */
export const isMeetUrl = (s: string) => /^https:\/\/meet\.google\.com\/\S+$/.test(s) && s.length <= 200;

export const MEET_ERROR = "El enlace tiene que empezar por https://meet.google.com/";

/** Enlace de una cita: el suyo o, si no tiene, el fijo. Solo en videollamadas confirmadas. */
export function meetLink(
  a: { kind: string; status: string; meet_url?: string | null }, fixed: string | null,
): string | null {
  if (a.kind !== "videollamada" || a.status !== "confirmada") return null;
  const url = a.meet_url || fixed;
  return url && isMeetUrl(url) ? url : null;
}

/** Fin de la cita en milisegundos. */
export const endsAt = (a: { starts_at: string; duration_min: number }) =>
  new Date(a.starts_at).getTime() + a.duration_min * 60000;

/** ¿Se puede entrar ya? Desde 15 min antes hasta el final de la cita. */
export function canJoin(a: { starts_at: string; duration_min: number }, now: number): boolean {
  return now >= new Date(a.starts_at).getTime() - JOIN_BEFORE_MIN * 60000 && now < endsAt(a);
}
