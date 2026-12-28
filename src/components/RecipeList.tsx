"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { DishThumb } from "@/components/RecipePhoto";
import { EmptyState, chip } from "@/components/ui";
import { getSupabase } from "@/lib/supabase";
import { demoRecipeLibrary } from "@/lib/demo-data";
import { fmtNum } from "@/lib/progress";
import { fetchLibrary, groupRecipes, type Recipe, type RecipeGroup } from "@/lib/recipes";

const num = (n: number | null) => fmtNum(Number(n) || 0);

/** Recetas de la biblioteca por categoría, con los valores de una ración (pestaña Recetas del buscador). */
export default function RecipeList({ onPick, disabled }: { onPick: (r: Recipe) => void; disabled?: boolean }) {
  const [groups, setGroups] = useState<RecipeGroup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [cat, setCat] = useState<string | null>(null); // id, "none" = sin categoría

  useEffect(() => {
    let alive = true;
    void (async () => {
      const sb = getSupabase();
      const lib = sb ? await fetchLibrary(sb) : { ...demoRecipeLibrary(), error: false };
      if (!alive) return;
      setFailed(lib.error);
      setGroups(groupRecipes(lib.categories, lib.recipes));
    })();
    return () => { alive = false; };
  }, []);

  if (failed) return <p className="text-xs text-danger" role="alert">No se pudieron cargar las recetas.</p>;
  if (!groups) return <p className="text-sm text-muted">Cargando…</p>;
  if (groups.length === 0) {
    return <EmptyState icon={BookOpen}>Aún no hay recetas. Créalas en <Link href="/coach/recetas" className="text-accent underline">Recetas</Link>.</EmptyState>;
  }
  const current = groups.find((g) => (g.category?.id ?? "none") === cat) ?? groups[0];
  return (
    <div className="space-y-3">
      <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Categorías de recetas">
        {groups.map((g) => (
          <button key={g.category?.id ?? "none"} onClick={() => setCat(g.category?.id ?? "none")}
            aria-pressed={g === current} className={chip(g === current)}>
            {g.category?.name ?? "Sin categoría"}
          </button>
        ))}
      </div>
      <ul className="divide-y divide-line">
        {current.recipes.map((r) => (
          <li key={r.id}>
            <button onClick={() => onPick(r)} disabled={disabled} className="flex w-full items-center gap-3 py-2.5 text-left disabled:opacity-60">
              <DishThumb url={r.photo_url} alt="" size={40} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{r.name}</span>
                <span className="mt-0.5 block text-xs text-muted">
                  1 ración · {num(r.kcal)} kcal · P {num(r.protein_g)} · G {num(r.fat_g)} · C {num(r.carbs_g)}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
