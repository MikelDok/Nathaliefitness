"use client";

// PDF del plan de comidas. Desde Plantillas (volver=lista), la flecha vuelve a la lista;
// si no, al editor.

import { use } from "react";
import { useSearchParams } from "next/navigation";
import MealPlanPdf from "@/components/print/MealPlanPdf";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const search = useSearchParams();
  const back = search.get("volver") === "lista" ? "/coach/plantillas?tab=nutricion"
    : `/coach/nutricion/${id}${search.get("from") === "plantillas" ? "?from=plantillas" : ""}`;
  return <MealPlanPdf planId={id} back={back} />;
}
