"use client";

// Avisos de revisión periódica para la clienta (reglas en lib/reviews).

import Link from "next/link";
import { CalendarClock, ChevronRight, Scale } from "lucide-react";
import { fmtReviewDay, type ReviewStatus } from "@/lib/reviews";

/** Tarjeta de Inicio: solo si le toca (o es la primera vez). Lleva al formulario de Progreso. */
export function ReviewCard({ status }: { status: ReviewStatus | null }) {
  if (!status?.due) return null;
  return (
    <Link href="/progreso#medicion" className="card flex items-center gap-3">
      <Scale size={20} strokeWidth={1.75} aria-hidden className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1">
        <span className="eyebrow block text-accent">Revisión</span>
        <span className="mt-1 block text-sm font-medium">
          {status.first ? "Registra tus medidas iniciales" : "Te toca revisión: pesaje, medidas y fotos"}
        </span>
        <span className="mt-0.5 block text-xs text-muted">
          {status.first
            ? "Tu peso y tus medidas de hoy serán tu punto de partida. Las fotos, si quieres."
            : "Pésate, toma tus medidas y, si quieres, hazte fotos."}
        </span>
      </span>
      <ChevronRight size={20} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
    </Link>
  );
}

/** Línea discreta en Progreso: cuándo es la próxima o que le toca ya. */
export function ReviewLine({ status }: { status: ReviewStatus | null }) {
  if (!status) return null;
  return (
    <p className="flex items-center gap-1.5 text-xs text-muted">
      <CalendarClock size={14} strokeWidth={1.75} aria-hidden className={status.due ? "text-accent" : ""} />
      {status.due
        ? status.first
          ? "Registra hoy tus medidas iniciales."
          : "Te toca revisión: guarda tu medición de hoy."
        : `Próxima revisión: ${fmtReviewDay(status.next)}`}
    </p>
  );
}
