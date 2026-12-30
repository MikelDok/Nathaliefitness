"use client";

// PDF del programa de entreno. Desde Plantillas (volver=lista), la flecha vuelve a la lista;
// si no, al editor.

import { use } from "react";
import { useSearchParams } from "next/navigation";
import ProgramPdf from "@/components/print/ProgramPdf";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const search = useSearchParams();
  const back = search.get("volver") === "lista" ? "/coach/plantillas"
    : `/coach/programas/${id}${search.get("from") === "plantillas" ? "?from=plantillas" : ""}`;
  return <ProgramPdf programId={id} back={back} />;
}
