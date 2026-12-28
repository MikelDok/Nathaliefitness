"use client";

import { useState } from "react";
import { ChevronLeft, Pencil } from "lucide-react";
import DeleteButton from "@/components/DeleteButton";
import { ICON } from "@/components/ui";
import { SOURCE_LABEL, macrosFor, type Food } from "@/lib/foods";
import { parseNum } from "@/lib/numbers";
import { fmtNum } from "@/lib/progress";

const MAX_GRAMS = 10000;

/**
 * Ficha del alimento: cantidad en gramos y los 4 valores, que se recalculan
 * al teclear. Móntala con `key` por alimento: la cantidad inicial solo se lee
 * al abrir.
 */
export default function FoodSheet({ food, initialGrams, saving, message, onSave, onClose, onEdit, onDelete, deleteArmed, deleteLabel = "Borrar" }: {
  /** sin `source`: valores copiados en una comida o receta */
  food: Omit<Food, "source"> & Partial<Pick<Food, "source">>;
  initialGrams: number;
  saving: boolean;
  message: string | null;
  onSave: (grams: number) => void;
  onClose: () => void;
  /** editar, solo en los alimentos propios */
  onEdit?: () => void;
  onDelete?: () => void;
  deleteArmed?: boolean;
  deleteLabel?: string;
}) {
  const [raw, setRaw] = useState(String(initialGrams).replace(".", ","));
  const grams = parseNum(raw);
  const valid = grams != null && grams > 0 && grams <= MAX_GRAMS;
  const m = macrosFor(food, valid ? grams : 0);
  const cells: [string, string, string][] = [
    ["Calorías", fmtNum(m.kcal), "kcal"],
    ["Proteína", fmtNum(m.protein_g), "g"],
    ["Grasa", fmtNum(m.fat_g), "g"],
    ["Carbh", fmtNum(m.carbs_g), "g"],
  ];

  return (
    <form className="card space-y-5" aria-label={`Ficha de ${food.name}`}
      onSubmit={(e) => { e.preventDefault(); if (valid && !saving) onSave(grams); }}>
      <div className="flex items-start gap-3">
        <button type="button" onClick={onClose} aria-label="Cerrar la ficha"
          className="-ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-raised text-muted">
          <ChevronLeft {...ICON} />
        </button>
        <div className="min-w-0 flex-1 pt-0.5">
          <h2 className="break-words text-lg font-bold leading-tight">{food.name}</h2>
          {food.brand && <p className="mt-0.5 text-sm text-muted">{food.brand}</p>}
        </div>
        {onEdit && (
          <button type="button" onClick={onEdit} aria-label={`Editar ${food.name}`} title="Editar"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted">
            <Pencil {...ICON} />
          </button>
        )}
        {onDelete && <DeleteButton armed={!!deleteArmed} onClick={onDelete} label={`${deleteLabel} ${food.name}`} />}
      </div>

      <label className="block">
        <span className="eyebrow">Cantidad</span>
        <span className="mt-2 flex items-center gap-3">
          <input value={raw} onChange={(e) => setRaw(e.target.value)} onFocus={(e) => e.target.select()}
            type="text" inputMode="decimal" autoFocus aria-label="Cantidad en gramos" aria-invalid={!valid}
            className="field figure w-36 bg-raised text-center text-[40px]" />
          <span className="text-sm text-muted">g (siempre en gramos)</span>
        </span>
      </label>
      {!valid && raw.trim() !== "" && (
        <p className="text-xs text-danger" role="status">Escribe los gramos en cifras, entre 0,1 y {fmtNum(MAX_GRAMS)}.</p>
      )}

      <button type="submit" disabled={!valid || saving} className="btn-primary w-full">
        {saving ? "Guardando…" : "Guardar"}
      </button>
      {message && <p className="text-xs text-danger" role="alert">{message}</p>}

      <dl className="grid grid-cols-2 gap-2">
        {cells.map(([label, value, unit], i) => (
          <div key={label} className="rounded-xl bg-raised p-3">
            <dt className="eyebrow">{label}</dt>
            <dd className="mt-2">
              <span className={`figure text-[32px] ${i === 0 ? "text-accent" : ""}`}>{value}</span>{" "}
              <span className="text-xs text-muted">{unit}</span>
            </dd>
          </div>
        ))}
      </dl>

      <div className="space-y-1 text-xs text-muted">
        <p>
          Por 100 g: {fmtNum(Number(food.kcal))} kcal · P {fmtNum(Number(food.protein_g))} · G {fmtNum(Number(food.fat_g))} · C {fmtNum(Number(food.carbs_g))}
        </p>
        {!food.source ? <p>Valores copiados al añadirlo: no cambian si luego editas el alimento.</p> : <p>
          Fuente:{" "}
          {food.source === "off" && food.source_ref ? (
            <a href={`https://es.openfoodfacts.org/product/${encodeURIComponent(food.source_ref)}`} target="_blank" rel="noopener noreferrer"
              className="text-accent underline">{SOURCE_LABEL.off}</a>
          ) : food.source === "bls" ? (
            <a href="https://doi.org/10.25826/Data20251217-134202-0" target="_blank" rel="noopener noreferrer"
              className="text-accent underline">{SOURCE_LABEL.bls}</a>
          ) : SOURCE_LABEL[food.source]}
          {food.source === "off" && " (licencia ODbL)"}
          {food.source === "bls" && " (CC BY 4.0; nombre traducido)"}
        </p>}
      </div>
    </form>
  );
}
