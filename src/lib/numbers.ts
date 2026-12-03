// Lectura de cifras escritas a mano en formularios (macros de nutrición…).

/**
 * "19,12" → 19.1 · "6.95" → 7 · "1.900" → 1.9 (el punto es decimal, no de
 * miles) · "" → null.
 * Acepta coma o punto como separador decimal y espacios alrededor.
 * Devuelve `NaN` si hay texto que no es un número no negativo (p. ej. "12a",
 * "-3"), para que el formulario pueda avisar en vez de guardar un 0.
 * Redondea a 1 decimal (las columnas son numeric(6,1)).
 */
export function parseNum(raw: string): number | null {
  const s = raw.trim().replace(",", ".");
  if (!s) return null;
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return NaN;
  return Math.round(Number(s) * 10) / 10;
}

/** Suma redondeada a 1 decimal (evita 0,30000000000000004 en los totales). */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
