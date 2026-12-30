// Fecha de nacimiento (profiles.birth_date, 0034): cumpleaños y lectura.
// Fechas "YYYY-MM-DD", siempre con el día de hoy por argumento.

import { parseLocalDay } from "@/lib/dates";

const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** ¿Cumple años hoy? Quien nació un 29 de febrero, el 28 los años no bisiestos. */
export function isBirthday(birth: string | null, today: string): boolean {
  if (!birth || birth.slice(0, 4) >= today.slice(0, 4)) return false;
  let day = birth.slice(5, 10);
  if (day === "02-29" && !leap(Number(today.slice(0, 4)))) day = "02-28";
  return today.slice(5, 10) === day;
}

/** "17 de mayo de 1990" */
export const fmtBirth = (birth: string): string =>
  parseLocalDay(birth).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });

/** Fecha escrita válida: completa, desde 1900 y no futura. */
export const validBirth = (v: string, today: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= "1900-01-01" && v <= today;
