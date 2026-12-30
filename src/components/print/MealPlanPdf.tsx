"use client";

// PDF del plan semanal de nutrición. Lo usan la coach (cualquier plan o
// plantilla, con `planId`) y la clienta (su plan activo, sin `planId`).
// La clienta nunca ve kcal ni macros: su consulta ni siquiera los pide.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import PrintPage, { SheetHeader, SheetNotes, SheetTitle, WeekPicker, weekFrom } from "@/components/print/PrintPage";
import { demo } from "@/lib/demo-data";
import { ingredientText, isFood, type Ingredient } from "@/lib/ingredientText";
import { currentWeek, sortBySlot } from "@/lib/meals";
import { round1 } from "@/lib/numbers";
import { fmtNum } from "@/lib/progress";
import { aggregate, formatItem, groupByCategory } from "@/lib/shopping";
import { getSupabase } from "@/lib/supabase";

type Plan = { id: string; title: string; weeks: number; starts_on: string | null; client_id: string | null };
type Macros = { kcal?: number | null; protein_g?: number | null; fat_g?: number | null; carbs_g?: number | null };
type Meal = Macros & {
  id: string; week: number; day: number; slot: string; name: string; ingredients: Ingredient[] | null; instructions: string | null;
};

const MEAL_SELECT = "id,week,day,slot,name,ingredients,instructions";
/** Alto útil de un A4 con los márgenes de @page (14 mm), en px, con un poco de holgura. */
const PAGE_PX = ((297 - 28) * 96) / 25.4 - 24;

/** "370 kcal · P 13,2 · G 6,7 · C 59,5" (proteína, grasa, hidratos). */
function macroLine(list: Macros[]) {
  const t = (k: keyof Macros) => fmtNum(round1(list.reduce((s, m) => s + Number(m[k] ?? 0), 0)));
  return `${t("kcal")} kcal · P ${t("protein_g")} · G ${t("fat_g")} · C ${t("carbs_g")}`;
}
const linesOf = (m: Meal) => (m.ingredients || []).filter((i) => isFood(i) || i.trim()).map(ingredientText);

export default function MealPlanPdf({ planId, back }: { planId?: string; back: string }) {
  const search = useSearchParams().get("semana");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [week, setWeek] = useState<number | "all">(1);
  const [macros, setMacros] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setPlan({ id: "demo", title: "Plan de ejemplo", weeks: 1, starts_on: null, client_id: null });
      setMeals(demo.mealDay.meals.map((m) => ({
        id: m.slot, week: 1, day: 1, slot: m.slot, name: m.name, ingredients: m.ingredients, instructions: m.instructions,
      })));
      setState("ready");
      return;
    }
    (async () => {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) { setState("error"); return; }
      const q = sb.from("meal_plans").select("id,title,weeks,starts_on,client_id");
      const { data: p, error } = await (planId ? q.eq("id", planId) : q.eq("client_id", u.user.id).eq("is_active", true)).maybeSingle();
      if (error) { console.error("[PDF]", error); setState("error"); return; }
      if (!p) { setState("ready"); return; }
      const [ms, n, who] = await Promise.all([
        sb.from("meals").select(planId ? `${MEAL_SELECT},kcal,protein_g,fat_g,carbs_g` : MEAL_SELECT)
          .eq("meal_plan_id", p.id).order("day").order("id"),
        sb.from("meal_plans").select("notes").eq("id", p.id).maybeSingle(),
        p.client_id ? sb.from("profiles").select("full_name").eq("id", p.client_id).maybeSingle() : null,
      ]);
      if (ms.error || n.error) { console.error("[PDF]", ms.error ?? n.error); setState("error"); return; }
      setPlan(p);
      setMeals(ms.data as unknown as Meal[]);
      setNotes((n.data as { notes: string | null } | null)?.notes ?? null);
      setName(who?.data?.full_name ?? null);
      setWeek(weekFrom(search, p.weeks || 1, currentWeek(p.starts_on, p.weeks || 1)));
      setState("ready");
    })();
  }, [planId, search]);

  if (state === "loading") return <p className="text-sm text-muted">Preparando el PDF…</p>;
  if (state === "error") return <p className="text-sm text-danger">No se pudo cargar el plan. Recarga la página.</p>;
  if (!plan) return <p className="text-sm text-muted">{planId ? "Plan no encontrado." : "Aún no tienes un plan de comidas activo."}</p>;

  const total = plan.weeks || 1;
  const list = week === "all" ? Array.from({ length: total }, (_, i) => i + 1) : [week];
  const label = week === "all" ? "Todas las semanas" : total > 1 ? `Semana ${week}` : null;

  return (
    <PrintPage back={back} title="Plan de nutrición"
      fileName={["Nutrición", plan.title, label, name].filter(Boolean).join(" - ")}
      waiting={list.some((w) => meals.some((m) => (m.week || 1) === w)) ? null : "Esta semana no tiene comidas"}
      options={total > 1 || planId ? (
        <>
          <WeekPicker weeks={total} value={week} onChange={setWeek} />
          {planId && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={macros} onChange={(e) => setMacros(e.target.checked)} className="mt-1 accent-[var(--color-accent)]" />
              <span>
                Incluir kcal y macros
                <span className="block text-xs text-muted">Déjalo sin marcar si se lo vas a enviar a la clienta: ella no las ve en la app.</span>
              </span>
            </label>
          )}
        </>
      ) : undefined}>
      {list.map((w, i) => (
        <Week key={w} meals={meals.filter((m) => (m.week || 1) === w)} macros={macros && !!planId} next={i > 0}
          title={total > 1 ? `Semana ${w}` : "Menú de la semana"}
          header={i === 0 && <SheetHeader kind="Plan de nutrición" title={plan.title} lines={[name, label]} />}
          notes={i === 0 ? notes : null} />
      ))}
    </PrintPage>
  );
}

/** Una semana: en una página si cabe; si no, una página por día. Al final, su compra. */
function Week({ meals, title, header, notes, macros, next }: {
  meals: Meal[]; title: string; header: React.ReactNode; notes: string | null; macros: boolean; next: boolean;
}) {
  const probe = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(false);
  // se mide una copia oculta con el ancho real del papel: en el móvil la hoja se ve más estrecha
  useLayoutEffect(() => {
    let alive = true;
    const measure = () => { if (alive && probe.current) setFits(probe.current.offsetHeight <= PAGE_PX); };
    measure();
    void document.fonts?.ready.then(measure); // con la fuente de reserva el alto es otro
    return () => { alive = false; };
  }, [meals, macros, title, header]);

  const days = [...new Set(meals.map((m) => m.day))].sort((a, b) => a - b)
    .map((day) => ({ day, meals: sortBySlot(meals.filter((m) => m.day === day)) }));
  const groups = groupByCategory(aggregate(meals, 1));

  const compact = (
    <>
      {header}
      <div className="mt-5"><SheetTitle>{title}</SheetTitle></div>
      <div className="mt-3 columns-2 gap-8">
        {days.map((d) => (
          <section key={d.day} className="mb-4 break-inside-avoid">
            <DayTitle day={d.day} meals={d.meals} macros={macros} />
            {d.meals.map((m) => <Dish key={m.id} meal={m} macros={macros} />)}
          </section>
        ))}
      </div>
    </>
  );

  return (
    <div className={next ? "mt-10 break-before-page print:mt-0" : ""}>
      <div ref={probe} aria-hidden inert className="invisible absolute -left-[9999px] top-0 w-[182mm] print:hidden">{compact}</div>
      {days.length === 0 ? (
        <>{header}<p className="mt-5 text-muted">{title}: sin comidas.</p></>
      ) : fits ? compact : (
        <>
          {header}
          {days.map((d, i) => (
            <section key={d.day} className={i > 0 ? "mt-8 break-before-page print:mt-0" : "mt-5"}>
              <SheetTitle>{title} · Día {d.day}</SheetTitle>
              {macros && <p className="mt-2 font-bold">Total del día: {macroLine(d.meals)}</p>}
              <div className="divide-y divide-line">
                {d.meals.map((m) => <Dish key={m.id} meal={m} macros={macros} full />)}
              </div>
            </section>
          ))}
        </>
      )}
      <SheetNotes text={notes} />
      {groups.length > 0 && (
        <section className="mt-10 break-before-page print:mt-0">
          <SheetTitle>Lista de la compra · {title}</SheetTitle>
          <p className="mt-1 text-muted">Para 1 persona</p>
          <div className="mt-3 gap-8 sm:columns-2 print:columns-2">
            {groups.map((g) => (
              <section key={g.category} className="mb-4 break-inside-avoid">
                <h3 className="font-bold text-accent">{g.category}</h3>
                <ul>
                  {g.items.map((i) => (
                    <li key={i.key} className="flex items-start gap-2 border-b border-line py-1">
                      <span aria-hidden className="mt-1 h-3.5 w-3.5 shrink-0 rounded-sm border border-muted" />
                      {formatItem(i, 1)}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function DayTitle({ day, meals, macros }: { day: number; meals: Meal[]; macros: boolean }) {
  return (
    <>
      <h3 className="break-after-avoid font-display text-[13pt] font-bold uppercase text-accent">Día {day}</h3>
      {macros && <p className="font-bold">{macroLine(meals)}</p>}
    </>
  );
}

/** Un plato. `full`: ingredientes en lista (página por día); si no, seguidos. */
function Dish({ meal, macros, full }: { meal: Meal; macros: boolean; full?: boolean }) {
  const lines = linesOf(meal);
  return (
    <div className={`break-inside-avoid ${full ? "py-3" : "mt-2"}`}>
      <p><span className="eyebrow">{meal.slot}</span></p>
      <p className="font-bold">{meal.name}</p>
      {macros && <p className="text-muted">{macroLine([meal])}</p>}
      {lines.length > 0 && (full ? (
        <ul className="mt-1 list-inside list-disc sm:columns-2 print:columns-2">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      ) : <p>{lines.join(" · ")}</p>)}
      {meal.instructions?.trim() && <p className="mt-1 whitespace-pre-line text-muted">{meal.instructions.trim()}</p>}
    </div>
  );
}
