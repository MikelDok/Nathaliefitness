"use client";

import { useEffect, useMemo, useState } from "react";
import { ShoppingCart } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { requireAuth } from "@/lib/config";
import type { Ingredient } from "@/lib/ingredientText";
import { aggregate, formatItem, groupByCategory } from "@/lib/shopping";
import { useShoppingChecks } from "@/lib/shoppingChecks";
import { useConfirm } from "@/lib/useConfirm";
import { demo } from "@/lib/demo-data";
import { currentWeek } from "@/lib/meals";
import { CheckDot, EmptyState, PageHeader, chip } from "@/components/ui";

type Meal = { week: number; day: number; ingredients: Ingredient[] | null };

export default function Compra() {
  const [meals, setMeals] = useState<Meal[]>([]);
  const [weeks, setWeeks] = useState(1);
  const [week, setWeek] = useState(1);
  const [days, setDays] = useState<Set<number>>(new Set());
  const [persons, setPersons] = useState(1);
  // plan y clienta con los que se guardan las casillas (null en la demo: solo en pantalla)
  const [owner, setOwner] = useState<{ plan: string; uid: string } | null>(null);
  const checks = useShoppingChecks(owner?.plan ?? null, owner?.uid ?? null);
  const uncheck = useConfirm(); // "Desmarcar todo" con doble toque
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const sb = requireAuth ? getSupabase() : null;
    if (!sb) {
      // demo: las comidas del día de ejemplo como semana 1, día 1
      const list = demo.mealDay.meals.map((m) => ({ week: 1, day: demo.mealDay.day, ingredients: m.ingredients }));
      setMeals(list); setDays(new Set([demo.mealDay.day])); setLoading(false);
      return;
    }
    (async () => {
      const { data: u } = await sb.auth.getUser();
      const uid = u.user?.id;
      if (!uid) { setLoading(false); return; }
      const { data: plan } = await sb.from("meal_plans").select("id,weeks,starts_on")
        .eq("client_id", uid).eq("is_active", true).maybeSingle(); // solo el plan activo (0021)
      if (!plan) { setLoading(false); return; }
      const { data: ms } = await sb.from("meals")
        .select("week,day,ingredients").eq("meal_plan_id", plan.id).order("week").order("day").order("id");
      const list = (ms as Meal[]) || [];
      setOwner({ plan: plan.id, uid });
      const w = currentWeek(plan.starts_on, plan.weeks || 1);
      setMeals(list);
      setWeeks(plan.weeks || 1);
      setWeek(w);
      setDays(new Set(list.filter((m) => m.week === w).map((m) => m.day)));
      setLoading(false);
    })();
  }, []);

  const weekMeals = useMemo(() => meals.filter((m) => m.week === week), [meals, week]);
  const planDays = useMemo(() => [...new Set(weekMeals.map((m) => m.day))].sort((a, b) => a - b), [weekMeals]);
  const items = useMemo(
    () => aggregate(weekMeals.filter((m) => days.has(m.day)), persons),
    [weekMeals, days, persons],
  );

  const bought = items.filter((i) => checks.isOn(week, i.key)).length;

  /** Al cambiar de semana se seleccionan todos sus días (cada semana tiene sus casillas). */
  function pickWeek(w: number) {
    setWeek(w);
    setDays(new Set(meals.filter((m) => m.week === w).map((m) => m.day)));
  }
  const toggleDay = (d: number) =>
    setDays((s) => { const n = new Set(s); if (n.has(d)) n.delete(d); else n.add(d); return n; });

  if (loading) return <main><p className="text-sm text-muted">Preparando tu lista…</p></main>;

  return (
    <main className="space-y-7">
      <PageHeader back="/nutricion" eyebrow="Nutrición" title="Lista de la compra" />

      {meals.length === 0 ? (
        <EmptyState icon={ShoppingCart}>
          Tu plan de comidas aún no tiene ingredientes. La lista se genera sola a partir de sus recetas.
        </EmptyState>
      ) : (
        <>
          <section className="space-y-4">
            {weeks > 1 && (
              <div>
                <p className="eyebrow">Semana</p>
                <div className="mt-2 flex flex-wrap gap-1" role="radiogroup" aria-label="Semana">
                  {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => (
                    <button key={w} onClick={() => pickWeek(w)} role="radio" aria-checked={w === week}
                      className={chip(w === week)}>
                      Semana {w}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
            <p className="eyebrow">Toca para incluir o quitar días</p>
            {planDays.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Esta semana aún no tiene comidas.</p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-1">
                {planDays.map((d) => (
                  <button key={d} onClick={() => toggleDay(d)} aria-pressed={days.has(d)} className={chip(days.has(d))}>
                    Día {d}
                  </button>
                ))}
              </div>
            )}
            </div>
            <div className="flex items-center gap-3">
              <p className="eyebrow">Personas</p>
              <div className="ml-auto flex items-center gap-2">
                <button onClick={() => setPersons((p) => Math.max(1, p - 1))} aria-label="Menos personas"
                  className="h-9 w-9 rounded-full bg-surface text-lg">−</button>
                <span className="figure w-8 text-center text-2xl">{persons}</span>
                <button onClick={() => setPersons((p) => Math.min(8, p + 1))} aria-label="Más personas"
                  className="h-9 w-9 rounded-full bg-surface text-lg">+</button>
              </div>
            </div>
          </section>

          <section>
            <div className="flex min-h-9 items-center justify-between gap-3 border-b border-line pb-2">
              <p className="eyebrow">
                Comprado <span className="figure text-base tracking-normal text-accent">{bought}</span> de {items.length}
              </p>
              {bought > 0 && (
                <button onClick={() => { if (uncheck.confirm("all")) checks.clear(week); }}
                  className={`chip min-h-9 shrink-0 ${uncheck.pending ? "bg-danger/15 text-danger" : "bg-surface text-ink"}`}>
                  {uncheck.pending ? "¿Desmarcar todo? Toca otra vez" : "Desmarcar todo"}
                </button>
              )}
            </div>
            {checks.failed && (
              <p role="status" className="mt-3 rounded-xl bg-danger/15 p-3 text-xs text-danger">
                Ahora mismo no se puede sincronizar tu lista. Puedes seguir marcando: lo guardaremos al volver la conexión, no cierres la app.
              </p>
            )}
            {items.length === 0 ? (
              <p className="py-4 text-sm text-muted">Selecciona al menos un día.</p>
            ) : (
              <div className="space-y-5 pt-3">
                {groupByCategory(items).map((g) => {
                  const on = g.items.filter((i) => checks.isOn(week, i.key));
                  const rows = [...g.items.filter((i) => !checks.isOn(week, i.key)), ...on]; // lo marcado, al final
                  return (
                    <div key={g.category}>
                      <p className="flex items-baseline justify-between gap-3 text-xs font-medium text-muted">
                        {g.category}
                        <span className={on.length === g.items.length ? "text-ok" : ""}>{on.length} de {g.items.length}</span>
                      </p>
                      <ul className="divide-y divide-line">
                        {rows.map((i) => {
                          const done = checks.isOn(week, i.key);
                          return (
                            <li key={i.key}>
                              <button onClick={() => checks.toggle(week, i.key)} role="checkbox" aria-checked={done}
                                className="flex w-full items-center gap-3 py-3 text-left">
                                <CheckDot on={done} />
                                <span className={`text-sm ${done ? "text-muted line-through" : ""}`}>{formatItem(i, persons)}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <p className="text-[11px] text-muted">
            Las cantidades se suman desde las recetas de los días elegidos y se multiplican por personas.
            Lo que marcas se guarda y lo ves igual en cualquier móvil con tu cuenta. Para empezar otra compra, toca “Desmarcar todo”.
          </p>
        </>
      )}
    </main>
  );
}
