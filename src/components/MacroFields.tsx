"use client";

/** Campos de kcal y macros (texto con coma, se leen con parseNum) con su etiqueta visible. */
export default function MacroFields({ values, onChange, what }: {
  values: [string, string, string, string];
  onChange: (i: number, v: string) => void;
  /** "de la comida", "de la receta": para lectores de pantalla */
  what: string;
}) {
  const labels = ["kcal", "Prot (g)", "Grasa (g)", "Carbs (g)"];
  return (
    <div className="grid grid-cols-4 gap-2">
      {labels.map((l, i) => (
        <label key={l} className="min-w-0">
          <span className="mb-1 block text-center text-[10px] text-muted">{l}</span>
          <input value={values[i]} onChange={(e) => onChange(i, e.target.value)}
            type="text" inputMode="decimal" aria-label={`${l} ${what}`}
            className="field figure min-w-0 bg-raised px-2 text-center text-base" />
        </label>
      ))}
    </div>
  );
}
