"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { deleteRow } from "@/lib/deleteRow";
import { useConfirm } from "@/lib/useConfirm";
import DeleteButton from "@/components/DeleteButton";
import { BookOpen, BookmarkPlus, Camera, Copy, Pencil, Plus, ShoppingCart, UtensilsCrossed, X } from "lucide-react";
import { EmptyState, ICON, PageHeader, chip } from "@/components/ui";
import { NotesEditor } from "@/components/PlanNotes";
import MacroFields from "@/components/MacroFields";
import { DishThumb, PhotoField, usePhotoDraft } from "@/components/RecipePhoto";
import { demo, demoRecipeLibrary } from "@/lib/demo-data";
import {
  dishOf, fetchLibrary, groupRecipes, removePhotoIfUnused, toLines, type Recipe, type RecipeCategory,
} from "@/lib/recipes";
import { MEAL_SLOTS as slots, MAX_MEAL_WEEKS, sortBySlot, currentWeek } from "@/lib/meals";
import { parseNum, round1 } from "@/lib/numbers";
import { GOALS, activatePlan, goalLabel } from "@/lib/mealPlans";
import { fmtNum } from "@/lib/progress";

/** Cifra de la base (numeric llega como número; null/0 → "0") con coma decimal. */
const num = (n: number | null) => fmtNum(Number(n) || 0);
/** Cifra de la base → texto del campo, con coma ("19,5"); null → vacío. */
const field = (n: number | null) => (n == null ? "" : String(Number(n)).replace(".", ","));

type Plan = {
  id: string; title: string; kcal_target: number | null; protein_g: number | null; fat_g: number | null; carbs_g: number | null;
  weeks: number; starts_on: string | null;
  client_id: string | null; goal: string | null; is_active: boolean;
};
type Meal = {
  id: string; week: number; day: number; slot: string; name: string; prep_minutes: number | null;
  kcal: number | null; protein_g: number | null; fat_g: number | null; carbs_g: number | null;
  ingredients: string[] | null; instructions: string | null; photo_url: string | null;
};

/** Demo (sin Supabase): un plan de ejemplo en memoria para probar el editor. */
const DEMO_PLAN: Plan = { id: "demo", title: "Plan de ejemplo", kcal_target: 1910, protein_g: 114, fat_g: 61, carbs_g: 209, weeks: 1, starts_on: null,
  client_id: "demo-client", goal: "mantenimiento", is_active: true };
const demoMeals = (): Meal[] => demo.mealDay.meals.map((m, i) => ({
  id: `dm${i}`, week: 1, day: 1, slot: m.slot, name: m.name, prep_minutes: null,
  kcal: m.kcal, protein_g: m.protein, fat_g: null, carbs_g: null,
  ingredients: m.ingredients, instructions: m.instructions, photo_url: m.photo_url,
}));
const demoId = () => `demo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const DEMO_NOTE = "En la demo esto no se guarda.";

export default function EditorPlan({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const from = useSearchParams().get("from") === "plantillas" ? "?from=plantillas" : ""; // se vuelve a Plantillas
  const [plan, setPlan] = useState<Plan | null>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [week, setWeek] = useState(1);
  const [day, setDay] = useState(1);
  // planificación: nº de semanas y fecha de inicio (para saber qué semana toca)
  const [planWeeks, setPlanWeeks] = useState(1);
  const [startsOn, setStartsOn] = useState("");
  const [planGoal, setPlanGoal] = useState("");
  const [clientName, setClientName] = useState("");
  const [planMsg, setPlanMsg] = useState<string | null>(null);
  const [slot, setSlot] = useState(slots[0]);
  const [name, setName] = useState("");
  const [kcal, setKcal] = useState(""); const [prot, setProt] = useState("");
  const [fat, setFat] = useState(""); const [carbs, setCarbs] = useState("");
  const [ingredients, setIngredients] = useState("");
  const [instructions, setInstructions] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  // comida en edición: el formulario lateral pasa de "Añadir" a "Guardar cambios"
  const [editing, setEditing] = useState<Meal | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const del = useConfirm(); // borrado con doble toque
  const [loading, setLoading] = useState(true);
  const photo = usePhotoDraft();
  const [me, setMe] = useState("");
  // biblioteca de recetas (se carga al abrir "Añadir desde biblioteca" o "Guardar como receta")
  const [lib, setLib] = useState<{ categories: RecipeCategory[]; recipes: Recipe[] } | null>(null);
  const [picker, setPicker] = useState(false);
  const [pickCat, setPickCat] = useState<string | null>(null); // id, "none" = sin categoría
  // "Guardar como receta": comida elegida y categoría
  const [toRecipe, setToRecipe] = useState<{ meal: Meal; categoryId: string } | null>(null);
  const [rowMsg, setRowMsg] = useState<{ id: string; text: string } | null>(null);

  async function load() {
    const sb = getSupabase();
    if (!sb) {
      if (loading) { setPlan(DEMO_PLAN); setMeals(demoMeals()); }
      setLoading(false);
      return;
    }
    if (!me) sb.auth.getUser().then(({ data }) => setMe(data.user?.id || ""));
    const [{ data: p }, { data: ms }] = await Promise.all([
      sb.from("meal_plans").select("id,title,kcal_target,protein_g,fat_g,carbs_g,weeks,starts_on,client_id,goal,is_active").eq("id", id).maybeSingle(),
      sb.from("meals").select("*").eq("meal_plan_id", id).order("week").order("day").order("slot"),
    ]);
    setPlan(p); setMeals((ms as Meal[]) || []);
    if (p?.client_id) {
      const { data: c } = await sb.from("profiles").select("full_name").eq("id", p.client_id).maybeSingle();
      setClientName(c?.full_name || "");
    }
    setPlanWeeks(p?.weeks || 1);
    setStartsOn(p?.starts_on || "");
    setPlanGoal(p?.goal || "");
    setWeek((w) => Math.min(w, p?.weeks || 1));
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  const weekMeals = meals.filter((m) => (m.week || 1) === week);
  const dayMeals = sortBySlot(weekMeals.filter((m) => m.day === day));
  const weeks = plan?.weeks || 1;
  const tot = (k: "kcal" | "protein_g" | "fat_g" | "carbs_g") =>
    round1(dayMeals.reduce((s, m) => s + (Number(m[k]) || 0), 0));

  /** Lee el formulario; null (y mensaje) si falta el nombre o una cifra no vale. */
  function readForm() {
    if (!name.trim()) { setMsg("Ponle nombre a la comida."); return null; }
    const [k, p, f, c] = [kcal, prot, fat, carbs].map(parseNum);
    if ([k, p, f, c].some((n) => Number.isNaN(n))) { setMsg("Revisa las macros: solo cifras, p. ej. 19,5."); return null; }
    return {
      slot, name: name.trim(),
      kcal: k ?? 0, protein_g: p ?? 0, fat_g: f ?? 0, carbs_g: c ?? 0,
      ingredients: toLines(ingredients),
      instructions: instructions.trim() || null,
    };
  }

  function clearForm() {
    setName(""); setKcal(""); setProt(""); setFat(""); setCarbs("");
    setIngredients(""); setInstructions("");
    photo.reset(null);
  }

  async function add() {
    setMsg(null);
    const fields = readForm();
    if (!fields) return;
    const sb = getSupabase();
    setSaving(true);
    const ph = await photo.commit(sb, me);
    if ("error" in ph) { setSaving(false); return; }
    if (!sb) {
      setMeals([...meals, { id: demoId(), week, day, prep_minutes: null, ...fields, photo_url: ph.url }]);
      setSaving(false); clearForm();
      return;
    }
    const { error } = await sb.from("meals").insert({ meal_plan_id: id, week, day, ...fields, photo_url: ph.url });
    setSaving(false);
    if (error) {
      console.error("[Nutrición]", error);
      if (ph.uploaded) void removePhotoIfUnused(sb, ph.url); // la foto nueva no la usa nadie
      setMsg("No se pudo añadir la comida.");
      return;
    }
    clearForm();
    load();
  }

  // ---------- Biblioteca de recetas ----------
  async function ensureLibrary() {
    if (lib) return lib;
    const sb = getSupabase();
    const next = sb ? await fetchLibrary(sb) : demoRecipeLibrary();
    if (sb && "error" in next && next.error) setMsg("No se pudo cargar la biblioteca (¿falta la migración 0020?).");
    setLib(next);
    return next;
  }

  async function openPicker() {
    setMsg(null);
    setPicker(true);
    const l = await ensureLibrary();
    const groups = groupRecipes(l.categories, l.recipes);
    setPickCat(groups[0] ? groups[0].category?.id ?? "none" : null);
  }

  /** Copia la receta en el formulario: Nathalie puede retocarla antes de Añadir. */
  function pickRecipe(r: Recipe) {
    setName(r.name);
    setKcal(field(r.kcal)); setProt(field(r.protein_g)); setFat(field(r.fat_g)); setCarbs(field(r.carbs_g));
    setIngredients((r.ingredients || []).join("\n"));
    setInstructions(r.instructions || "");
    photo.reset(r.photo_url);
    setPicker(false);
    setMsg(`"${r.name}" copiada al formulario: revísala y pulsa Añadir comida.`);
    nameRef.current?.focus({ preventScroll: true });
  }

  async function startToRecipe(m: Meal) {
    setRowMsg(null);
    const l = await ensureLibrary();
    setToRecipe({ meal: m, categoryId: l.categories[0]?.id || "" });
  }

  /** Guarda una comida del plan en la biblioteca (copia; la foto se comparte, no se duplica). */
  async function saveToRecipe() {
    if (!toRecipe) return;
    const { meal, categoryId } = toRecipe;
    const sb = getSupabase();
    if (!sb) { setToRecipe(null); setRowMsg({ id: meal.id, text: DEMO_NOTE }); return; }
    const { data, error } = await sb.from("recipes")
      .insert({ coach_id: me, category_id: categoryId || null, ...dishOf(meal) }).select("id").single();
    if (error) { console.error("[Nutrición]", error); setRowMsg({ id: meal.id, text: "No se pudo guardar como receta." }); return; }
    setToRecipe(null);
    setLib(null); // se recarga la próxima vez
    setRowMsg({ id: meal.id, text: data ? "Guardada en Recetas." : "" });
  }

  /** Carga una comida en el formulario lateral para editarla. */
  function startEdit(m: Meal) {
    setMsg(null);
    setEditing(m);
    setSlot(m.slot); setName(m.name);
    setKcal(field(m.kcal)); setProt(field(m.protein_g)); setFat(field(m.fat_g)); setCarbs(field(m.carbs_g));
    setIngredients((m.ingredients || []).join("\n"));
    setInstructions(m.instructions || "");
    photo.reset(m.photo_url);
    setPicker(false);
    // en el móvil el formulario está debajo de la lista
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    nameRef.current?.focus({ preventScroll: true });
  }

  function cancelEdit() {
    setEditing(null); setMsg(null);
    setSlot(slots[0]);
    clearForm();
  }

  /** Guarda la comida en edición. No toca semana, día ni plan: se queda donde estaba. */
  async function saveEdit() {
    if (!editing) return;
    setMsg(null);
    const fields = readForm();
    if (!fields) return;
    const sb = getSupabase();
    setSaving(true);
    const ph = await photo.commit(sb, me);
    if ("error" in ph) { setSaving(false); return; }
    if (!sb) {
      setMeals(meals.map((m) => (m.id === editing.id ? { ...m, ...fields, photo_url: ph.url } : m)));
      setSaving(false); cancelEdit();
      return;
    }
    const { error } = await sb.from("meals").update({ ...fields, photo_url: ph.url }).eq("id", editing.id);
    setSaving(false);
    if (error) {
      console.error("[Nutrición]", error);
      if (ph.uploaded) void removePhotoIfUnused(sb, ph.url);
      setMsg("No se pudieron guardar los cambios.");
      return;
    }
    // la foto anterior solo se borra si ninguna otra comida ni receta la usa (policy de la 0020)
    if (editing.photo_url && editing.photo_url !== ph.url) void removePhotoIfUnused(sb, editing.photo_url);
    cancelEdit();
    load();
  }

  async function remove(m: Meal) {
    if (!del.confirm(m.id)) return;
    const sb = getSupabase();
    if (editing?.id === m.id) cancelEdit();
    if (!sb) { setMeals(meals.filter((x) => x.id !== m.id)); return; }
    const failed = await deleteRow(sb, "meals", m.id);
    if (failed) { setRowMsg({ id: m.id, text: failed }); return; }
    void removePhotoIfUnused(sb, m.photo_url);
    load();
  }

  /** Copia de la comida en el mismo día y franja (con su foto), para variar una parte. */
  async function duplicate(m: Meal) {
    setMsg(null); setRowMsg(null);
    const { id: _id, ...rest } = m;
    void _id;
    const sb = getSupabase();
    if (!sb) { setMeals([...meals, { ...rest, id: demoId() }]); return; }
    const { error } = await sb.from("meals").insert({ meal_plan_id: id, ...rest });
    if (error) { console.error("[Nutrición]", error); setRowMsg({ id: m.id, text: "No se pudo duplicar." }); return; }
    load();
  }

  async function copyDayToNext() {
    setMsg(null);
    const sb = getSupabase();
    if (day >= 7) return;
    if (!sb) { setMsg(DEMO_NOTE); return; }
    if (dayMeals.length === 0) { setMsg("Este día está vacío."); return; }
    if (weekMeals.some((m) => m.day === day + 1)) { setMsg(`El día ${day + 1} ya tiene comidas.`); return; }
    const { error } = await sb.from("meals").insert(dayMeals.map((m) => ({
      meal_plan_id: id, week, day: day + 1, slot: m.slot, name: m.name,
      prep_minutes: m.prep_minutes,
      kcal: m.kcal, protein_g: m.protein_g, fat_g: m.fat_g, carbs_g: m.carbs_g,
      ingredients: m.ingredients, instructions: m.instructions, photo_url: m.photo_url,
    })));
    if (error) setMsg("No se pudo copiar el día.");
    else { setMsg(`Día ${day} copiado al ${day + 1}.`); load(); }
  }

  /** Copia todas las comidas de la semana actual a la siguiente (vacía), como en programas. */
  async function copyWeekToNext() {
    setMsg(null);
    const sb = getSupabase();
    if (week >= weeks) return;
    if (!sb) { setMsg(DEMO_NOTE); return; }
    if (weekMeals.length === 0) { setMsg("Esta semana está vacía, nada que copiar."); return; }
    if (meals.some((m) => (m.week || 1) === week + 1)) { setMsg(`La semana ${week + 1} ya tiene comidas.`); return; }
    const { error } = await sb.from("meals").insert(weekMeals.map((m) => ({
      meal_plan_id: id, week: week + 1, day: m.day, slot: m.slot, name: m.name,
      prep_minutes: m.prep_minutes,
      kcal: m.kcal, protein_g: m.protein_g, fat_g: m.fat_g, carbs_g: m.carbs_g,
      ingredients: m.ingredients, instructions: m.instructions, photo_url: m.photo_url,
    })));
    if (error) setMsg("No se pudo copiar la semana.");
    else { setMsg(`Semana ${week} copiada a la ${week + 1}.`); load(); }
  }

  /** Hace que la clienta vea este plan (la RPC desactiva el anterior). */
  async function activate() {
    setPlanMsg(null);
    const sb = getSupabase();
    if (!sb) { setPlanMsg(DEMO_NOTE); return; }
    if (!(await activatePlan(sb, id))) { setPlanMsg("No se pudo activar el plan."); return; }
    load();
  }

  /** Guarda objetivo, nº de semanas y fecha de inicio. No deja quitar semanas con comidas. */
  async function savePlan() {
    setPlanMsg(null);
    const sb = getSupabase();
    if (!plan) return;
    if (!sb) { setPlanMsg(DEMO_NOTE); return; }
    const withMeals = [...new Set(meals.map((m) => m.week || 1))].filter((w) => w > planWeeks).sort((a, b) => a - b);
    if (withMeals.length) {
      setPlanMsg(`${withMeals.length > 1 ? "Las semanas" : "La semana"} ${withMeals.join(", ")} ${withMeals.length > 1 ? "tienen" : "tiene"} comidas: vacíala${withMeals.length > 1 ? "s" : ""} antes de quitarla${withMeals.length > 1 ? "s" : ""}.`);
      return;
    }
    const { error } = await sb.from("meal_plans")
      .update({ weeks: planWeeks, starts_on: startsOn || null, goal: planGoal || null }).eq("id", id);
    if (error) { setPlanMsg("No se pudo guardar la planificación (¿falta la migración 0014?)."); return; }
    setPlanMsg(startsOn
      ? `Guardado. Hoy toca la semana ${currentWeek(startsOn, planWeeks)}; la clienta la verá por defecto.`
      : "Guardado. Sin fecha de inicio, la clienta ve por defecto la semana 1.");
    load();
  }

  if (loading) return <p className="text-sm text-muted">Cargando…</p>;
  if (!plan) return <p className="text-sm text-muted">Plan no encontrado.</p>;

  return (
    <main className="space-y-8">
      <PageHeader back={from ? "/coach/plantillas?tab=nutricion" : "/coach/nutricion"} eyebrow="Plan de comidas" title={plan.title}
        right={
          <Link href={`/coach/nutricion/${id}/compra${from}`} className="chip mt-1 shrink-0 gap-1.5 bg-surface text-ink">
            <ShoppingCart size={16} strokeWidth={1.75} aria-hidden /> Lista de la compra
          </Link>
        }>
        {plan.kcal_target
          ? `Objetivo: ${num(plan.kcal_target)} kcal · P ${plan.protein_g != null ? num(plan.protein_g) : "—"} · G ${plan.fat_g != null ? num(plan.fat_g) : "—"} · C ${plan.carbs_g != null ? num(plan.carbs_g) : "—"}`
          : null}
      </PageHeader>

      {/* ---------- Para quién y estado ---------- */}
      <div className="-mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
        {!plan.client_id ? (
          <span className="chip min-h-6 bg-surface px-2.5 text-[10px] text-ink">Plantilla</span>
        ) : (
          <>
            <span>Plan de <span className="text-ink">{clientName || (getSupabase() ? "la clienta" : "Laura")}</span></span>
            {plan.is_active
              ? <span className="chip min-h-6 bg-ok/15 px-2.5 text-[10px] text-ok">Activo · es el que ve</span>
              : (
                <>
                  <span className="chip min-h-6 bg-surface px-2.5 text-[10px] text-ink">En preparación · aún no lo ve</span>
                  <button onClick={activate} className="chip min-h-7 bg-ok/15 text-ok">Activar</button>
                </>
              )}
          </>
        )}
        {goalLabel(plan.goal) && <span className="chip min-h-6 bg-surface px-2.5 text-[10px] text-ink">{goalLabel(plan.goal)}</span>}
      </div>

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        {/* ---------- Día ---------- */}
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            {weeks > 1 && (
              <div className="-mx-5 flex gap-1 overflow-x-auto px-5 lg:mx-0 lg:px-0" role="tablist" aria-label="Semanas">
                {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => (
                  <button key={w} onClick={() => setWeek(w)} role="tab" aria-selected={w === week} className={chip(w === week)}>
                    Semana {w}
                  </button>
                ))}
              </div>
            )}
            <div className="-mx-5 flex gap-1 overflow-x-auto px-5 lg:mx-0 lg:px-0" role="tablist" aria-label="Días">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <button key={d} onClick={() => setDay(d)} role="tab" aria-selected={d === day} className={chip(d === day)}>
                  Día {d}
                </button>
              ))}
            </div>
          </div>

          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
              <p className="eyebrow">{weeks > 1 ? `Semana ${week} · ` : ""}Día {day} · {dayMeals.length} comidas</p>
              <p className="text-xs text-muted">
                <span className="figure text-sm text-ink">{fmtNum(tot("kcal"))}</span> kcal · P {fmtNum(tot("protein_g"))} · G {fmtNum(tot("fat_g"))} · C {fmtNum(tot("carbs_g"))}
              </p>
            </div>
            {dayMeals.length === 0 ? (
              <EmptyState icon={UtensilsCrossed}>Día vacío. Añade la primera comida.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {dayMeals.map((m) => (
                  <li key={m.id} className="py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="eyebrow">{m.slot}</p>
                        <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
                          <span className="truncate">{m.name}</span>
                          {m.photo_url && <Camera size={14} strokeWidth={1.75} aria-label="Con foto" className="shrink-0 text-muted" />}
                        </p>
                        <p className="mt-0.5 text-xs text-muted">{num(m.kcal)} kcal · P {num(m.protein_g)} · G {num(m.fat_g)} · C {num(m.carbs_g)}</p>
                      </div>
                      <div className="flex shrink-0 items-center">
                        <button onClick={() => startEdit(m)} aria-label={`Editar ${m.name}`} aria-pressed={editing?.id === m.id}
                          className={`flex h-9 w-9 items-center justify-center rounded-full ${editing?.id === m.id ? "bg-raised text-accent" : "text-ink"}`}>
                          <Pencil {...ICON} />
                        </button>
                        <button onClick={() => duplicate(m)} aria-label={`Duplicar ${m.name}`} title="Duplicar"
                          className="flex h-9 w-9 items-center justify-center rounded-full text-ink">
                          <Copy {...ICON} />
                        </button>
                        <button onClick={() => (toRecipe?.meal.id === m.id ? setToRecipe(null) : startToRecipe(m))}
                          aria-label={`Guardar ${m.name} como receta`} aria-expanded={toRecipe?.meal.id === m.id} title="Guardar como receta"
                          className={`flex h-9 w-9 items-center justify-center rounded-full ${toRecipe?.meal.id === m.id ? "bg-raised text-accent" : "text-ink"}`}>
                          <BookmarkPlus {...ICON} />
                        </button>
                        <DeleteButton armed={del.pending === m.id} onClick={() => remove(m)} label={`Quitar ${m.name}`} />
                      </div>
                    </div>
                    {toRecipe?.meal.id === m.id && (
                      <div className="mt-2 space-y-2 rounded-xl bg-surface p-3">
                        <p className="text-xs text-muted">Guardar como receta (una copia) en la categoría:</p>
                        <div className="flex items-center gap-2">
                        <select value={toRecipe.categoryId} aria-label="Categoría de la receta"
                          onChange={(e) => setToRecipe({ meal: m, categoryId: e.target.value })}
                          className="field min-w-0 flex-1 bg-raised py-2">
                          <option value="">Sin categoría</option>
                          {(lib?.categories || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <button onClick={saveToRecipe} className="chip shrink-0 bg-ink text-bg">Guardar</button>
                        <button onClick={() => setToRecipe(null)} aria-label="Cancelar" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted">
                          <X size={18} strokeWidth={1.75} aria-hidden />
                        </button>
                        </div>
                      </div>
                    )}
                    {rowMsg?.id === m.id && rowMsg.text && <p className="mt-1 text-xs text-accent" role="status">{rowMsg.text}</p>}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-3 flex flex-wrap gap-1">
              <button onClick={copyDayToNext} className="chip gap-1.5 bg-surface text-ink">
                <Copy size={14} strokeWidth={1.75} aria-hidden /> Copiar día {day} al {day + 1}
              </button>
              {week < weeks && (
                <button onClick={copyWeekToNext} className="chip gap-1.5 bg-surface text-ink">
                  <Copy size={14} strokeWidth={1.75} aria-hidden /> Copiar semana {week} a la {week + 1}
                </button>
              )}
            </div>
          </section>
        </div>

        {/* ---------- Lateral: añadir y planificar ---------- */}
        <div className="space-y-5">
          <section ref={formRef} className="card scroll-mt-4 space-y-3">
            <p className="eyebrow">
              {editing
                ? `Editar comida · ${weeks > 1 ? `semana ${editing.week || 1}, ` : ""}día ${editing.day}`
                : `Añadir comida ${weeks > 1 ? `a la semana ${week}, día ${day}` : `al día ${day}`}`}
            </p>
            {!editing && (picker ? (
              <div className="space-y-2 rounded-xl bg-raised p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium">Elige una receta</p>
                  <button onClick={() => setPicker(false)} aria-label="Cerrar la biblioteca"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-muted">
                    <X size={18} strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
                {!lib ? (
                  <p className="text-xs text-muted">Cargando…</p>
                ) : lib.recipes.length === 0 ? (
                  <p className="text-xs text-muted">
                    Tu biblioteca está vacía. Crea recetas en <Link href="/coach/recetas" className="text-accent underline">Recetas</Link> o
                    guarda una comida del plan con el icono de marcador.
                  </p>
                ) : (() => {
                  const groups = groupRecipes(lib.categories, lib.recipes);
                  const current = groups.find((g) => (g.category?.id ?? "none") === pickCat) ?? groups[0];
                  return (
                    <>
                      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Categorías de recetas">
                        {groups.map((g) => {
                          const key = g.category?.id ?? "none";
                          return (
                            <button key={key} onClick={() => setPickCat(key)} role="tab" aria-selected={current === g}
                              className={`${chip(current === g)} ${current === g ? "" : "bg-surface"}`}>
                              {g.category?.name ?? "Sin categoría"}
                            </button>
                          );
                        })}
                      </div>
                      <ul className="max-h-72 divide-y divide-line overflow-y-auto">
                        {current.recipes.map((r) => (
                          <li key={r.id}>
                            <button onClick={() => pickRecipe(r)} className="flex w-full items-center gap-3 py-2 text-left">
                              <DishThumb url={r.photo_url} alt="" size={40} />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm">{r.name}</span>
                                <span className="block text-xs text-muted">{r.kcal != null ? `${num(r.kcal)} kcal` : "Sin kcal"}</span>
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  );
                })()}
              </div>
            ) : (
              <button onClick={openPicker} className="chip w-full justify-center gap-1.5 bg-raised text-ink">
                <BookOpen size={14} strokeWidth={1.75} aria-hidden /> Añadir desde biblioteca
              </button>
            ))}
            <div className="flex gap-2">
              <select value={slot} onChange={(e) => setSlot(e.target.value)} aria-label="Momento"
                className="field w-auto bg-raised">
                {slots.map((s) => <option key={s}>{s}</option>)}
              </select>
              <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Nombre del plato" aria-label="Nombre del plato"
                className="field min-w-0 flex-1 bg-raised" />
            </div>
            <MacroFields what="de la comida" values={[kcal, prot, fat, carbs]}
              onChange={(i, v) => [setKcal, setProt, setFat, setCarbs][i](v)} />
            <textarea value={ingredients} onChange={(e) => setIngredients(e.target.value)}
              placeholder={"Ingredientes (uno por línea):\n200 g lentejas\n100 g remolacha cocida"} rows={3}
              aria-label="Ingredientes" className="field bg-raised" />
            <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)}
              placeholder="Instrucciones (opcional)" rows={2}
              aria-label="Instrucciones" className="field bg-raised" />
            <PhotoField draft={photo} alt={name} />
            {msg && <p className="text-xs text-accent" role="status">{msg}</p>}
            {editing ? (
              <div className="flex gap-2">
                <button onClick={saveEdit} disabled={saving || photo.busy} className="btn-primary flex-1">
                  {saving ? "Guardando…" : "Guardar cambios"}
                </button>
                <button onClick={cancelEdit} className="chip bg-raised px-5 text-ink">
                  Cancelar
                </button>
              </div>
            ) : (
              <button onClick={add} disabled={saving || photo.busy} className="btn-primary w-full">
                <Plus size={18} strokeWidth={2.25} aria-hidden /> {saving ? "Añadiendo…" : "Añadir comida"}
              </button>
            )}
          </section>

          <section className="card space-y-3">
            <p className="eyebrow">Planificación</p>
            <select value={planGoal} onChange={(e) => setPlanGoal(e.target.value)} aria-label="Objetivo del plan"
              className="field bg-raised py-2">
              <option value="">Sin objetivo</option>
              {GOALS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs text-muted">
                Semanas
                <select value={planWeeks} onChange={(e) => setPlanWeeks(+e.target.value)}
                  className="field w-auto bg-raised px-3 py-2">
                  {Array.from({ length: MAX_MEAL_WEEKS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="flex flex-1 items-center gap-2 text-xs text-muted">
                Empieza el
                <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)}
                  className="field min-w-0 flex-1 bg-raised py-2" />
              </label>
            </div>
            <p className="text-xs text-muted">
              Con fecha de inicio, la clienta ve por defecto la semana que le toca (el plan rota al acabar).
            </p>
            <button onClick={savePlan} className="btn-primary w-full">Guardar planificación</button>
            {planMsg && <p className="text-xs text-accent">{planMsg}</p>}
          </section>

          <NotesEditor table="meal_plans" id={id} />
        </div>
      </div>
    </main>
  );
}
