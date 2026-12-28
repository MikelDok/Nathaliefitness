"use client";

// Base de alimentos de la entrenadora (0025). El buscador es el mismo que el
// del día de la dieta y el de las recetas; aquí Guardar solo apunta el uso.

import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import FoodPicker from "@/components/FoodPicker";
import { PageHeader } from "@/components/ui";

export default function Alimentos() {
  const router = useRouter();
  return (
    <main>
      <FoodPicker wide
        onRecipe={async (r) => { router.push(`/coach/recetas?receta=${r.id}`); return null; }}
        header={(create) => (
          <PageHeader eyebrow="Nutrición" title="Alimentos"
            right={
              <button onClick={create} className="chip mt-1 shrink-0 gap-1.5 bg-surface text-ink">
                <Plus size={16} strokeWidth={1.75} aria-hidden /> Crear alimento
              </button>
            }>
            Valores por 100 g. Solo los ves tú.
          </PageHeader>
        )} />
    </main>
  );
}
