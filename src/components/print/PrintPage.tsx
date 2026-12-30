"use client";

// Marco común de los PDF (nutrición, entreno y evolución): barra con opciones
// que no se imprime y hoja blanca (.sheet, globals.css). El PDF lo guarda el
// navegador con window.print(), sin librerías.

import { useEffect } from "react";
import Image from "next/image";
import { Printer } from "lucide-react";
import { PageHeader, chip } from "@/components/ui";

export default function PrintPage({ back, title, fileName, waiting, options, children }: {
  back: string; title: string;
  /** nombre propuesto del PDF (el navegador usa el título de la página) */
  fileName: string;
  /** motivo por el que aún no se puede imprimir ("Cargando fotos…") */
  waiting?: string | null;
  options?: React.ReactNode;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const before = document.title;
    document.title = fileName.replace(/[\\/:*?"<>|]+/g, "-");
    return () => { document.title = before; };
  }, [fileName]);

  return (
    <main>
      <div className="mb-6 space-y-5 print:hidden">
        <PageHeader back={back} eyebrow="Descargar PDF" title={title} />
        {options && <div className="card space-y-4">{options}</div>}
        <div className="space-y-2">
          <button onClick={() => window.print()} disabled={!!waiting} className="btn-primary w-full sm:w-auto">
            <Printer size={18} strokeWidth={2} aria-hidden /> {waiting || "Imprimir o guardar como PDF"}
          </button>
          <p className="text-xs text-muted">
            En la ventana que se abre, elige «Guardar como PDF». En iPhone, toca Compartir y «Guardar en Archivos».
          </p>
        </div>
      </div>
      <article className="sheet rounded-[14px] p-5 sm:p-8 print:rounded-none print:p-0">{children}</article>
    </main>
  );
}

/** Cabecera de la hoja: logo, tipo de documento, título y datos. */
export function SheetHeader({ kind, title, lines }: { kind: string; title: string; lines: (string | null | undefined)[] }) {
  return (
    <header className="flex items-center gap-4 border-b-2 border-accent pb-3">
      <Image src="/logo.png" alt="NEA FITNESS" width={64} height={64} priority className="shrink-0 rounded-xl" />
      <div className="min-w-0">
        <p className="eyebrow text-accent">{kind}</p>
        <h1 className="mt-1 break-words text-[20pt]">{title}</h1>
        <p className="mt-1 text-muted">{lines.filter(Boolean).join(" · ")}</p>
      </div>
    </header>
  );
}

export function SheetTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="break-after-avoid border-b border-line pb-1 font-display text-[14pt] font-bold uppercase">{children}</h2>;
}

/** Indicaciones generales del plan o del programa. */
export function SheetNotes({ text }: { text: string | null }) {
  if (!text?.trim()) return null;
  return (
    <section className="mt-6">
      <SheetTitle>Indicaciones de tu entrenadora</SheetTitle>
      <p className="mt-2 whitespace-pre-line">{text.trim()}</p>
    </section>
  );
}

/** Una semana o todas. Con una sola semana no hay nada que elegir. */
export function WeekPicker({ weeks, value, onChange }: { weeks: number; value: number | "all"; onChange: (w: number | "all") => void }) {
  if (weeks <= 1) return null;
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Semana">
      {[...Array.from({ length: weeks }, (_, i) => i + 1), "all" as const].map((w) => (
        <button key={w} role="radio" aria-checked={value === w} onClick={() => onChange(w)}
          className={`${chip(value === w)} ${value === w ? "" : "bg-raised"}`}>
          {w === "all" ? "Todas" : `Semana ${w}`}
        </button>
      ))}
    </div>
  );
}

/** Semana de la dirección (?semana=2) dentro del plan; si no vale, `fallback`. */
export function weekFrom(raw: string | null, weeks: number, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= weeks ? n : fallback;
}
