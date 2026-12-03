// Definición única de las medidas de progreso. La usan el formulario de la
// clienta, la ficha de la entrenadora, la exportación a Excel y el informe
// imprimible: añadir una medida nueva se hace aquí y en una migración.

export type MeasurementKey =
  | "weight_kg" | "neck_cm" | "chest_cm" | "biceps_l_cm" | "biceps_r_cm" | "waist_cm" | "hip_cm"
  | "thigh_l_cm" | "thigh_r_cm" | "calf_l_cm" | "calf_r_cm"
  // legado
  | "shoulders_cm" | "arm_cm" | "thigh_cm" | "calf_cm" | "legs_cm";

export type Measurement = { id: string; measured_at: string; note: string | null } &
  Record<MeasurementKey, number | null>;

export type Field = {
  key: MeasurementKey;
  /** nombre completo: formulario, Excel y gráficas */
  label: string;
  /** nombre corto para tablas, chips e historial ("Bíceps izq."); si falta, label */
  short?: string;
  unit: string;
  /** las parejas izquierdo/derecho comparten grupo y van en la misma fila del formulario */
  group?: string;
  /** lado dentro de la pareja, para el formulario */
  side?: "Izq." | "Der.";
  /** de legado: fuera del formulario; se muestra y exporta solo si hay datos */
  legacy?: boolean;
};

/** Orden en el que se muestran en todas las pantallas (el de Nathalie, y al final las de legado). */
export const FIELDS: Field[] = [
  { key: "weight_kg", label: "Peso", unit: "kg" },
  { key: "neck_cm", label: "Cuello", unit: "cm" },
  { key: "chest_cm", label: "Pecho", unit: "cm" },
  { key: "biceps_l_cm", label: "Bíceps izquierdo", short: "Bíceps izq.", unit: "cm", group: "Bíceps", side: "Izq." },
  { key: "biceps_r_cm", label: "Bíceps derecho", short: "Bíceps der.", unit: "cm", group: "Bíceps", side: "Der." },
  { key: "waist_cm", label: "Cintura", unit: "cm" },
  { key: "hip_cm", label: "Cadera", unit: "cm" },
  { key: "thigh_l_cm", label: "Muslo izquierdo", short: "Muslo izq.", unit: "cm", group: "Muslo", side: "Izq." },
  { key: "thigh_r_cm", label: "Muslo derecho", short: "Muslo der.", unit: "cm", group: "Muslo", side: "Der." },
  { key: "calf_l_cm", label: "Gemelo izquierdo", short: "Gemelo izq.", unit: "cm", group: "Gemelo", side: "Izq." },
  { key: "calf_r_cm", label: "Gemelo derecho", short: "Gemelo der.", unit: "cm", group: "Gemelo", side: "Der." },
  // Legado (0019): se medían sin lado. Salen del formulario, pero los valores
  // antiguos se siguen viendo (historial, gráficas, ficha, Excel e informe) si
  // los hay. No se convierten a izquierdo/derecho.
  { key: "arm_cm", label: "Brazo (antiguo)", unit: "cm", legacy: true },
  { key: "thigh_cm", label: "Muslo (antiguo)", unit: "cm", legacy: true },
  { key: "calf_cm", label: "Gemelo (antiguo)", unit: "cm", legacy: true },
  { key: "shoulders_cm", label: "Hombros", unit: "cm", legacy: true },
  // Nunca tuvo formulario (muslo y gemelo la sustituyeron).
  { key: "legs_cm", label: "Piernas", unit: "cm", legacy: true },
];

/** Nombre corto de una medida. */
export const shortLabel = (f: Field) => f.short ?? f.label;

/** Columnas para el .select() de Supabase. */
export const SELECT = ["id", "measured_at", "note", ...FIELDS.map((f) => f.key)].join(",");

/** Peso y cintura: siempre visibles en el formulario de la clienta. */
export const MAIN_FIELDS = FIELDS.filter((f) => f.key === "weight_kg" || f.key === "waist_cm");

/** El resto: van dentro del desplegable "Más medidas". Sin las de legado. */
export const EXTRA_FIELDS = FIELDS.filter((f) => !f.legacy && !MAIN_FIELDS.includes(f));

/** Filas del desplegable: una medida sola, o una pareja izquierdo | derecho. */
export type FormRow = { label: string; fields: Field[] };
export const EXTRA_ROWS: FormRow[] = EXTRA_FIELDS.reduce<FormRow[]>((rows, f) => {
  const prev = rows[rows.length - 1];
  if (f.group && prev?.label === f.group) prev.fields.push(f);
  else rows.push({ label: f.group ?? f.label, fields: [f] });
  return rows;
}, []);

/** Solo las medidas con algún dato: evita tablas de 10 columnas vacías. */
export function usedFields(rows: Measurement[]): Field[] {
  return FIELDS.filter((f) => rows.some((r) => r[f.key] != null));
}

/** Una fila por fecha, con las cabeceras en español, para el .xlsx. */
export function toExportRows(rows: Measurement[]): Record<string, string | number>[] {
  const cols = usedFields(rows);
  return rows.map((r) => {
    const row: Record<string, string | number> = { Fecha: r.measured_at };
    cols.forEach((f) => { row[`${f.label} (${f.unit})`] = r[f.key] ?? ""; });
    row["Nota"] = r.note ?? "";
    return row;
  });
}

/** "12/03/2025" a partir de un date de Postgres (YYYY-MM-DD). */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("es-ES");
}
