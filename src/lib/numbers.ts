// Lectura de cifras escritas a mano en formularios (macros de nutrición…).
// Fuente única: cualquier campo numérico nuevo que se escriba a mano debe usarla.

/** Punto de miles: grupos de exactamente 3 cifras ("1.900", "12.500", "1.900,5"). */
const THOUSANDS = /^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/;
/** Número simple con coma o punto decimal ("19,12", "6.95", "5.", ",5"). */
const PLAIN = /^(\d+([.,]\d*)?|[.,]\d+)$/;

/**
 * Lee una cifra escrita a mano y la redondea a 1 decimal (las columnas son
 * numeric(6,1)) o a los que se pidan (2 para euros). Vacío → null. Si hay texto que no es un número no negativo
 * ("12a", "-3", "1,2,3") devuelve `NaN`, para que el formulario avise en vez
 * de guardar un 0.
 *
 * - Un punto seguido de exactamente 3 cifras es de miles:
 *   "1.900" → 1900 · "12.500" → 12500 · "1.900,5" → 1900.5.
 * - En otro caso, coma o punto son decimales:
 *   "6.95" → 7 · "6,95" → 7 · "19,12" → 19.1 · "0.500" → 0.5.
 */
export function parseNum(raw: string, decimals = 1): number | null {
  const s = raw.trim();
  if (!s) return null;
  let n: number;
  if (THOUSANDS.test(s)) n = Number(s.replace(/\./g, "").replace(",", "."));
  else if (PLAIN.test(s)) n = Number(s.replace(",", "."));
  else return NaN;
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

/** Suma redondeada a 1 decimal (evita 0,30000000000000004 en los totales). */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
