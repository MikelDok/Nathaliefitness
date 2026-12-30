"use client";

// Informe de evolución de una clienta, para la coach (vista en
// components/print). Solo con las fotos que ella ha compartido.

import { use } from "react";
import EvolutionPdf from "@/components/print/EvolutionPdf";

export default function InformeProgreso({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <EvolutionPdf clientId={id} back={`/coach/clientes/${id}`} />;
}
