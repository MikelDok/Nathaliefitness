"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, FileDown, Salad, ShoppingCart, UtensilsCrossed } from "lucide-react";
import { EmptyState, PageHeader, chip } from "@/components/ui";
import { DishThumb } from "@/components/RecipePhoto";
import PlanNotes from "@/components/PlanNotes";

// Decisión de Nathalie: la clienta no ve kcal ni macros (para todas, sin
// opción por clienta). Siguen en la base y en el panel de la coach.

const compraLink = (
  <Link href="/compra" className="chip shrink-0 gap-1.5 bg-surface text-ink">
    <ShoppingCart size={16} strokeWidth={1.75} aria-hidden /> Compra
  </Link>
);
import { getSupabase } from "@/lib/supabase";
import { requireAuth } from "@/lib/config";
import { demo } from "@/lib/demo-data";
import { ingredientText, type Ingredient } from "@/lib/ingredientText";
import { sortBySlot, currentWeek } from "@/lib/meals";

type Plan = { id: string; title: string; weeks: number; starts_on: string | null };
type Meal = {
  id: string; week: number; day: number; slot: string; name: string;
  ingredients: Ingredient[] | null; instructions: string | null; photo_url: string | null;
};

/**
 * Comidas de un día. Con foto: miniatura en la fila y foto grande al
 * desplegar (carga diferida: solo se descarga al abrirla).
 */
function MealList({ meals }: { meals: Meal[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-line">
      {meals.map((m) => {
        const more = !!(m.ingredients?.length || m.instructions || m.photo_url);
        const isOpen = open === m.id && more;
        return (
          <li key={m.id} className="py-3.5">
            <button onClick={() => setOpen(open === m.id ? null : m.id)} aria-expanded={more ? isOpen : undefined}
              className="flex w-full items-center gap-3 text-left">
              {m.photo_url && <DishThumb url={m.photo_url} alt="" size={52} />}
              <span className="min-w-0 flex-1">
                <span className="eyebrow block">{m.slot}</span>
                <span className="mt-1 block font-medium leading-snug">{m.name}</span>
              </span>
              {more && (
                <ChevronDown size={20} strokeWidth={1.75} aria-hidden
                  className={`shrink-0 text-muted transition-transform ${isOpen ? "rotate-180" : ""}`} />
              )}
            </button>
            {isOpen && (
              <div className="mt-3 space-y-3 rounded-xl bg-surface p-4">
                {m.photo_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.photo_url} alt={m.name} width={1000} height={750} loading="lazy" decoding="async"
                    className="aspect-[4/3] w-full rounded-lg bg-raised object-cover" />
                )}
                {m.ingredients?.length ? (
                  <div>
                    <p className="eyebrow">Ingredientes</p>
                    <ul className="mt-1 list-inside list-disc text-xs text-muted">
                      {m.ingredients.map((i, idx) => <li key={idx}>{ingredientText(i)}</li>)}
                    </ul>
                  </div>
                ) : null}
                {m.instructions && (
                  <div>
                    <p className="eyebrow">Instrucciones</p>
                    <p className="mt-1 whitespace-pre-line text-xs text-muted">{m.instructions}</p>
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function Nutricion() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [notes, setNotes] = useState<string | null>(null);
  const [week, setWeek] = useState(1);
  const [day, setDay] = useState(1);
  const [loading, setLoading] = useState(requireAuth);

  useEffect(() => {
    if (!requireAuth) return;
    const sb = getSupabase();
    if (!sb) { setLoading(false); return; }
    (async () => {
      const { data: u } = await sb.auth.getUser();
      const uid = u.user?.id;
      if (!uid) { setLoading(false); return; }
      const { data: p } = await sb
        .from("meal_plans")
        .select("id,title,weeks,starts_on")
        .eq("client_id", uid)
        .eq("is_active", true) // solo el plan activo (0021); sin activo, estado vacío
        .maybeSingle();
      if (!p) { setLoading(false); return; }
      setPlan(p);
      // aparte: sin la 0027 esta consulta falla y el plan se ve igual
      sb.from("meal_plans").select("notes").eq("id", p.id).maybeSingle()
        .then(({ data }) => setNotes((data as { notes: string | null } | null)?.notes ?? null));
      // con fecha de inicio, la semana que toca hoy; si no, la 1
      const w = currentWeek(p.starts_on, p.weeks || 1);
      setWeek(w);
      const { data: ms } = await sb.from("meals").select("id,week,day,slot,name,ingredients,instructions,photo_url").eq("meal_plan_id", p.id).order("day").order("id");
      const list = (ms as Meal[]) || [];
      setMeals(list);
      const first = list.filter((m) => (m.week || 1) === w).map((m) => m.day).sort((a, b) => a - b)[0];
      if (first && (p.weeks || 1) > 1) setDay(first);
      setLoading(false);
    })();
  }, []);

  // ---------- Demo ----------
  if (!requireAuth) {
    const d = demo.mealDay;
    return (
      <main className="space-y-7">
        <PageHeader eyebrow="Nutrición" title="Plan de comidas" right={compraLink} />
        <MealList meals={d.meals.map((m) => ({
          id: m.slot, week: 1, day: 1, slot: m.slot, name: m.name,
          ingredients: m.ingredients, instructions: m.instructions, photo_url: m.photo_url,
        }))} />
      </main>
    );
  }

  // ---------- Real ----------
  if (loading) return <main><p className="text-sm text-muted">Cargando tu plan…</p></main>;

  const weekMeals = meals.filter((m) => (m.week || 1) === week);
  const dayMeals = sortBySlot(weekMeals.filter((m) => m.day === day));
  const days = [...new Set(weekMeals.map((m) => m.day))].sort((a, b) => a - b);
  const weeks = plan?.weeks || 1;
  /** Al cambiar de semana, se abre su primer día con comidas. */
  const pickWeek = (w: number) => {
    setWeek(w);
    const first = meals.filter((m) => (m.week || 1) === w).map((m) => m.day).sort((a, b) => a - b)[0];
    setDay(first ?? 1);
  };

  return (
    <main className="space-y-7">
      <PageHeader eyebrow="Nutrición" title={plan ? plan.title : "Plan de comidas"} right={
        <div className="flex shrink-0 flex-col items-end gap-1">
          {compraLink}
          {plan && (
            <Link href={`/nutricion/pdf?semana=${week}`} aria-label="Descargar PDF del plan" className="chip shrink-0 gap-1.5 bg-surface text-ink">
              <FileDown size={16} strokeWidth={1.75} aria-hidden /> PDF
            </Link>
          )}
        </div>
      } />

      {!plan ? (
        <EmptyState icon={Salad}>Tu entrenadora aún no te ha asignado un plan de comidas.</EmptyState>
      ) : (
        <>
          <div className="space-y-2">
          {weeks > 1 && (
            <div className="-mx-5 flex gap-1 overflow-x-auto px-5" role="tablist" aria-label="Semanas">
              {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => (
                <button key={w} onClick={() => pickWeek(w)} role="tab" aria-selected={w === week}
                  className={chip(w === week, true)}>
                  Semana {w}
                  {plan.starts_on && w === currentWeek(plan.starts_on, weeks) && (
                    <span className={`ml-1 ${w === week ? "" : "text-accent2"}`}>· hoy</span>
                  )}
                </button>
              ))}
            </div>
          )}
          {days.length > 0 && (
            <div className="-mx-5 flex gap-1 overflow-x-auto px-5" role="tablist" aria-label="Días">
              {days.map((d) => (
                <button key={d} onClick={() => setDay(d)} role="tab" aria-selected={d === day} className={chip(d === day, true)}>
                  Día {d}
                </button>
              ))}
            </div>
          )}
          </div>

          {dayMeals.length === 0 ? (
            <EmptyState icon={UtensilsCrossed}>Este día aún no tiene comidas.</EmptyState>
          ) : (
            <MealList key={`${week}-${day}`} meals={dayMeals} />
          )}
          <PlanNotes text={notes} />
        </>
      )}

      <p className="text-[11px] text-muted">
        Pautas de fitness y bienestar; no sustituyen consejo médico o dietético clínico.
      </p>
    </main>
  );
}
