"use client";

// Editor de un plan de comidas, día a día: cada franja es una tarjeta a la
// que se añaden alimentos en gramos (o una receta) y todo se suma solo. Las
// comidas escritas a mano (sin alimentos) llevan sus macros a mano.

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { deleteRow } from "@/lib/deleteRow";
import { useConfirm } from "@/lib/useConfirm";
import DeleteButton from "@/components/DeleteButton";
import { BookmarkPlus, ChevronLeft, Copy, FileDown, Pencil, Plus, ShoppingCart, X } from "lucide-react";
import { ICON, PageHeader, chip } from "@/components/ui";
import { NotesEditor } from "@/components/PlanNotes";
import { AllergyNotice } from "@/components/ClientNotes";
import MacroFields from "@/components/MacroFields";
import FoodPicker from "@/components/FoodPicker";
import FoodRows, { Figures, percentOf } from "@/components/FoodRows";
import FoodSheet from "@/components/FoodSheet";
import { DishThumb, PhotoField, usePhotoDraft } from "@/components/RecipePhoto";
import { demo, demoRecipeLibrary } from "@/lib/demo-data";
import {
  dishOf, fetchLibrary, recipeDish, removePhotoIfUnused, toLines, type DishFields, type Recipe, type RecipeCategory,
} from "@/lib/recipes";
import type { SavedFood } from "@/lib/foods";
import {
  dishTotals, ingredientFood, isFood, isFoodDish, proposedName, renamed, toIngredient, type Ingredient,
} from "@/lib/ingredients";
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
  ingredients: Ingredient[] | null; instructions: string | null; photo_url: string | null;
};

const sameSlot = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** ¿Se le pueden añadir alimentos? Las que llevan los macros a mano, no: el total dejaría de cuadrar. */
const takesFoods = (m: Meal) => isFoodDish(m.ingredients) || (m.ingredients?.length === 0 && !Number(m.kcal));

/** Lo abierto al lado del día (en el móvil, en su lugar). */
type Aside =
  | { kind: "add"; slot: string; /** comida a la que se añade; null = nueva */ target: string | null }
  | { kind: "food"; mealId: string; index: number }
  | { kind: "form" };

/** Demo (sin Supabase): un plan de ejemplo en memoria para probar el editor. */
const DEMO_PLAN: Plan = { id: "demo", title: "Plan de ejemplo", kcal_target: 1910, protein_g: 114, fat_g: 61, carbs_g: 209, weeks: 1, starts_on: null,
  client_id: "demo-client", goal: "mantenimiento", is_active: true };
const demoMeals = (): Meal[] => demo.mealDay.meals.map((m, i) => ({
  id: `dm${i}`, week: 1, day: 1, slot: m.slot, name: m.name, prep_minutes: null,
  kcal: m.kcal, protein_g: m.protein, fat_g: "fat" in m ? m.fat ?? null : null, carbs_g: "carbs" in m ? m.carbs ?? null : null,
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
  // alergias de la clienta (notas privadas); undefined si no se han podido leer
  const [allergies, setAllergies] = useState<string | null | undefined>(null);
  const [herAllergies, setHerAllergies] = useState<string | null>(null); // las del cuestionario (0035)
  /** planificación asignada en la ficha: manda sobre el objetivo escrito en el plan */
  const [assigned, setAssigned] = useState<Pick<Plan, "protein_g" | "fat_g" | "carbs_g"> & { kcal: number } | null>(null);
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
  // biblioteca de recetas (se carga al abrir "Guardar como receta")
  const [lib, setLib] = useState<{ categories: RecipeCategory[]; recipes: Recipe[] } | null>(null);
  const [aside, setAside] = useState<Aside | null>(null);
  const asideRef = useRef<HTMLDivElement>(null);
  const [foodMsg, setFoodMsg] = useState<string | null>(null);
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
      sb.from("meals").select("*").eq("meal_plan_id", id).order("week").order("day").order("slot").order("id"),
    ]);
    setPlan(p); setMeals((ms as Meal[]) || []);
    if (p?.client_id) {
      const { data: c } = await sb.from("profiles").select("full_name").eq("id", p.client_id).maybeSingle();
      setClientName(c?.full_name || "");
      // select("*"): sin la 0031 la columna no existe y la consulta no debe fallar
      const { data: n, error } = await sb.from("client_notes").select("*").eq("client_id", p.client_id).maybeSingle();
      const [i, t] = await Promise.all([
        sb.from("nutrition_intake").select("allergies").eq("client_id", p.client_id).maybeSingle(),
        sb.from("nutrition_targets").select("kcal,protein_g,fat_g,carbs_g").eq("client_id", p.client_id).maybeSingle(),
      ]);
      // sin la 0035 la tabla no existe: entonces no hay cuestionario que comprobar
      const unread = error || (i.error && !["PGRST205", "42P01"].includes(i.error.code));
      setAllergies(unread ? undefined : n?.allergies ?? null);
      setHerAllergies(i.data?.allergies ?? null);
      setAssigned(t.data);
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

  // en el móvil, lo que se abre ocupa el sitio del día: se ve desde arriba
  useEffect(() => {
    if (aside) asideRef.current?.scrollIntoView({ block: window.innerWidth < 1024 ? "start" : "nearest" });
  }, [aside?.kind]);

  function goTo(w: number, d: number) {
    setWeek(w); setDay(d);
    if (aside?.kind !== "form") setAside(null); // lo abierto era de otro día
  }

  // ---------- Alimentos del día ----------
  function openAdd(slot: string) {
    // sigue con la última comida hecha con alimentos; si ya tiene nombre propio (o es una receta), una nueva
    const last = dayMeals.filter((m) => sameSlot(m.slot, slot) && takesFoods(m)).at(-1);
    const auto = last && last.name === proposedName(last.ingredients ?? []);
    setRowMsg(null); setEditing(null);
    setAside({ kind: "add", slot, target: auto ? last.id : null });
  }

  /** Crea una comida en el día abierto; devuelve su id o null si falla. */
  async function insertMeal(slot: string, dish: DishFields): Promise<string | null> {
    const row = { week, day, slot, prep_minutes: null, ...dish };
    const sb = getSupabase();
    let saved: Meal;
    if (!sb) saved = { id: demoId(), ...row };
    else {
      const { data, error } = await sb.from("meals").insert({ meal_plan_id: id, ...row }).select("*").single();
      if (error) { console.error("[Nutrición]", error); return null; }
      saved = data as Meal;
    }
    setMeals((ms) => [...ms, saved]);
    return saved.id;
  }

  /** Guarda los alimentos de una comida con su total recalculado (y su nombre, si es el propuesto). */
  async function saveIngredients(m: Meal, ingredients: Ingredient[]): Promise<boolean> {
    const fields = { ingredients, ...dishTotals(ingredients), name: renamed(m.name, m.ingredients ?? [], ingredients) };
    const sb = getSupabase();
    if (sb) {
      // .single(): si la RLS no deja (0 filas), da error en vez de callar
      const { error } = await sb.from("meals").update(fields).eq("id", m.id).select("id").single();
      if (error) { console.error("[Nutrición]", error); return false; }
    }
    setMeals((ms) => ms.map((x) => (x.id === m.id ? { ...x, ...fields } : x)));
    return true;
  }

  async function addFood(food: SavedFood, grams: number): Promise<string | null> {
    if (aside?.kind !== "add") return "No se pudo añadir.";
    const item = toIngredient(food, grams);
    const m = meals.find((x) => x.id === aside.target);
    if (m) return (await saveIngredients(m, [...(m.ingredients ?? []), item])) ? null : "No se pudo añadir. Inténtalo de nuevo.";
    const ingredients = [item];
    const newId = await insertMeal(aside.slot, {
      name: proposedName(ingredients), ingredients, ...dishTotals(ingredients), instructions: null, photo_url: null,
    });
    if (!newId) return "No se pudo añadir. Inténtalo de nuevo.";
    setAside((a) => (a?.kind === "add" ? { ...a, target: newId } : a)); // lo siguiente, a la misma comida
    return null;
  }

  /** La receta entra como una comida aparte de la franja: copia de una ración. */
  async function addRecipe(r: Recipe): Promise<string> {
    if (aside?.kind !== "add") return "No se pudo añadir.";
    return (await insertMeal(aside.slot, recipeDish(r))) ? `Añadida: ${r.name} (1 ración)` : "No se pudo añadir la receta.";
  }

  async function changeGrams(m: Meal, index: number, grams: number) {
    setSaving(true); setFoodMsg(null);
    const ok = await saveIngredients(m, (m.ingredients ?? []).map((i, k) => (k === index && isFood(i) ? { ...i, qty: round1(grams) } : i)));
    setSaving(false);
    if (ok) setAside(null); else setFoodMsg("No se pudo guardar. Inténtalo de nuevo.");
  }

  /** Quita un alimento. Si era el último y la comida no tiene nada más suyo, se quita también. */
  async function removeFood(m: Meal, index: number) {
    if (saving || !del.confirm(`ing:${m.id}:${index}`)) return;
    const rest = (m.ingredients ?? []).filter((_, k) => k !== index);
    const bare = !rest.length && !m.photo_url && !m.instructions && m.name === proposedName(m.ingredients ?? []);
    setSaving(true); setFoodMsg(null);
    if (bare) {
      const sb = getSupabase();
      const failed = sb ? await deleteRow(sb, "meals", m.id) : null;
      if (failed) setFoodMsg(failed);
      else { setMeals((ms) => ms.filter((x) => x.id !== m.id)); setAside(null); }
    } else if (await saveIngredients(m, rest)) setAside(null);
    else setFoodMsg("No se pudo quitar. Inténtalo de nuevo.");
    setSaving(false);
  }

  /** Lee el formulario; null (y mensaje) si falta el nombre o una cifra no vale. */
  function readForm() {
    if (!name.trim()) { setMsg("Ponle nombre a la comida."); return null; }
    const base = { slot, name: name.trim(), instructions: instructions.trim() || null };
    if (editing && takesFoods(editing)) return base; // alimentos y totales, desde el día
    const [k, p, f, c] = [kcal, prot, fat, carbs].map(parseNum);
    if ([k, p, f, c].some((n) => Number.isNaN(n))) { setMsg("Revisa las macros: solo cifras, p. ej. 19,5."); return null; }
    return {
      ...base,
      kcal: k ?? 0, protein_g: p ?? 0, fat_g: f ?? 0, carbs_g: c ?? 0,
      ingredients: toLines(ingredients),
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
    if (!fields || !("kcal" in fields)) return;
    const sb = getSupabase();
    setSaving(true);
    const ph = await photo.commit(sb, me);
    if ("error" in ph) { setSaving(false); return; }
    if (!sb) {
      setMeals([...meals, { id: demoId(), week, day, prep_minutes: null, ...fields, photo_url: ph.url }]);
      setSaving(false); clearForm(); setAside(null);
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
    clearForm(); setAside(null);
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
    setIngredients((m.ingredients || []).filter((i) => typeof i === "string").join("\n"));
    setInstructions(m.instructions || "");
    photo.reset(m.photo_url);
    showForm();
  }

  function showForm() {
    setAside({ kind: "form" });
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      nameRef.current?.focus({ preventScroll: true });
    });
  }

  function startManual() {
    setMsg(null); setEditing(null); setSlot(slots[0]);
    clearForm();
    showForm();
  }

  function cancelEdit() {
    setEditing(null); setMsg(null); setAside(null);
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
    else if ((aside?.kind === "food" && aside.mealId === m.id) || (aside?.kind === "add" && aside.target === m.id)) setAside(null);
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

  // objetivo del día: el asignado en la ficha y, si no hay, el del plan
  const aim = assigned ?? { kcal: plan?.kcal_target ?? null, protein_g: plan?.protein_g ?? null, fat_g: plan?.fat_g ?? null, carbs_g: plan?.carbs_g ?? null };
  const target = Number(aim.kcal) || null;
  const left = target ? round1(target - tot("kcal")) : 0;
  // todas las franjas y, al final, las antiguas con otro nombre
  const daySlots = [...slots, ...new Set(dayMeals.map((m) => m.slot).filter((x) => !slots.some((k) => sameSlot(k, x))))];
  const openMeal = aside?.kind === "food" ? meals.find((m) => m.id === aside.mealId) : undefined;
  const openItem = aside?.kind === "food" ? openMeal?.ingredients?.[aside.index] : undefined;
  const byFoods = !!editing && takesFoods(editing);

  if (loading) return <p className="text-sm text-muted">Cargando…</p>;
  if (!plan) return <p className="text-sm text-muted">Plan no encontrado.</p>;

  /** Una comida dentro de su franja, con sus acciones y sus alimentos. */
  function mealRow(m: Meal) {
    return (
      <li key={m.id} className="py-3 last:pb-0">
        <div className="flex items-start gap-2">
          {m.photo_url && <DishThumb url={m.photo_url} alt="" size={40} />}
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-medium">{m.name}</p>
            <p className="mt-0.5 text-xs text-muted">
              {num(m.kcal)} kcal · P {num(m.protein_g)} · G {num(m.fat_g)} · C {num(m.carbs_g)}
              {!takesFoods(m) && target ? ` · ${percentOf(Number(m.kcal) || 0, target)}` : ""}
            </p>
          </div>
        </div>
        {takesFoods(m) && (m.ingredients?.length ?? 0) > 0 && (
          <div className="mt-1">
            <FoodRows ingredients={m.ingredients!} target={target}
              active={aside?.kind === "food" && aside.mealId === m.id ? aside.index : undefined}
              onOpen={(index) => { setFoodMsg(null); setEditing(null); setAside({ kind: "food", mealId: m.id, index }); }} />
          </div>
        )}
        <div className="-ml-2 flex items-center">
          <button onClick={() => startEdit(m)} aria-label={`Editar ${m.name}`} title="Nombre, foto e instrucciones" aria-pressed={editing?.id === m.id}
            className={`flex h-9 w-9 items-center justify-center rounded-full ${editing?.id === m.id ? "bg-raised text-accent" : "text-muted"}`}>
            <Pencil {...ICON} />
          </button>
          <button onClick={() => duplicate(m)} aria-label={`Duplicar ${m.name}`} title="Duplicar"
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted">
            <Copy {...ICON} />
          </button>
          <button onClick={() => (toRecipe?.meal.id === m.id ? setToRecipe(null) : startToRecipe(m))}
            aria-label={`Guardar ${m.name} como receta`} aria-expanded={toRecipe?.meal.id === m.id} title="Guardar como receta"
            className={`flex h-9 w-9 items-center justify-center rounded-full ${toRecipe?.meal.id === m.id ? "bg-raised text-accent" : "text-muted"}`}>
            <BookmarkPlus {...ICON} />
          </button>
          <DeleteButton armed={del.pending === m.id} onClick={() => remove(m)} label={`Quitar ${m.name}`} />
        </div>
        {toRecipe?.meal.id === m.id && (
          <div className="mt-2 space-y-2 rounded-xl bg-raised p-3">
            <p className="text-xs text-muted">Guardar como receta (una copia) en la categoría:</p>
            <div className="flex items-center gap-2">
              <select value={toRecipe.categoryId} aria-label="Categoría de la receta"
                onChange={(e) => setToRecipe({ meal: m, categoryId: e.target.value })}
                className="field min-w-0 flex-1 py-2">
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
    );
  }

  return (
    <main className="space-y-8">
      <PageHeader back={from ? "/coach/plantillas?tab=nutricion" : "/coach/nutricion"} eyebrow="Plan de comidas" title={plan.title}
        right={
          <div className="mt-1 flex shrink-0 flex-col items-end gap-1 sm:flex-row">
            <Link href={`/coach/nutricion/${id}/compra${from}`} className="chip gap-1.5 bg-surface text-ink">
              <ShoppingCart size={16} strokeWidth={1.75} aria-hidden /> Lista de la compra
            </Link>
            <Link href={`/coach/nutricion/${id}/pdf?semana=${week}${from && "&from=plantillas"}`} className="chip gap-1.5 bg-surface text-ink">
              <FileDown size={16} strokeWidth={1.75} aria-hidden /> Descargar PDF
            </Link>
          </div>
        }>
        {target
          ? `Objetivo${assigned ? " asignado" : ""}: ${num(target)} kcal · P ${aim.protein_g != null ? num(aim.protein_g) : "—"} · G ${aim.fat_g != null ? num(aim.fat_g) : "—"} · C ${aim.carbs_g != null ? num(aim.carbs_g) : "—"}`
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

      <AllergyNotice text={allergies} fromClient={herAllergies} />
      {allergies === undefined && (
        <p className="rounded-xl bg-danger/15 p-3 text-xs text-danger">No se han podido comprobar sus alergias. Míralas en su ficha.</p>
      )}

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        {/* ---------- Día ---------- */}
        <div className={`min-w-0 space-y-5 lg:block ${aside ? "hidden" : ""}`}>
          <div className="space-y-2">
            {weeks > 1 && (
              <div className="-mx-5 flex gap-1 overflow-x-auto px-5 lg:mx-0 lg:px-0" role="tablist" aria-label="Semanas">
                {Array.from({ length: weeks }, (_, i) => i + 1).map((w) => (
                  <button key={w} onClick={() => goTo(w, day)} role="tab" aria-selected={w === week} className={chip(w === week)}>
                    Semana {w}
                  </button>
                ))}
              </div>
            )}
            <div className="-mx-5 flex gap-1 overflow-x-auto px-5 lg:mx-0 lg:px-0" role="tablist" aria-label="Días">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <button key={d} onClick={() => goTo(week, d)} role="tab" aria-selected={d === day} className={chip(d === day)}>
                  Día {d}
                </button>
              ))}
            </div>
          </div>

          <section className="space-y-3" aria-label={`${weeks > 1 ? `Semana ${week}, ` : ""}día ${day}`}>
            <div className="space-y-3 border-b border-line pb-4">
              <Figures cells={[
                ["Prot", fmtNum(tot("protein_g"))], ["Grasa", fmtNum(tot("fat_g"))], ["Carbh", fmtNum(tot("carbs_g"))],
                ["Objetivo", target ? num(target) : "—"], ["Calorías", fmtNum(tot("kcal"))],
              ]} />
              {target && (
                <div className="space-y-1.5">
                  <div role="progressbar" aria-label="Calorías del día" aria-valuemin={0} aria-valuemax={target}
                    aria-valuenow={Math.min(tot("kcal"), target)} aria-valuetext={`${fmtNum(tot("kcal"))} de ${num(target)} kcal`}
                    className="h-2 overflow-hidden rounded-full bg-raised">
                    <div className={`h-full rounded-full ${left < 0 ? "bg-danger" : "bg-accent"}`}
                      style={{ width: `${Math.min(100, (tot("kcal") / target) * 100)}%` }} />
                  </div>
                  <p className="flex justify-between text-xs text-muted">
                    <span className={left < 0 ? "text-danger" : ""}>{left < 0 ? `Se pasa ${fmtNum(-left)} kcal` : `Quedan ${fmtNum(left)} kcal`}</span>
                    <span>{percentOf(tot("kcal"), target)} del objetivo</span>
                  </p>
                </div>
              )}
            </div>

            {daySlots.map((sl) => {
              const list = dayMeals.filter((m) => sameSlot(m.slot, sl));
              const kc = round1(list.reduce((t, m) => t + (Number(m.kcal) || 0), 0));
              return (
                <section key={sl} className="card py-3" aria-label={sl}>
                  <div className="flex items-center gap-3">
                    <h2 className="eyebrow min-w-0 flex-1">{sl}</h2>
                    {list.length > 0 && <p className="text-xs text-muted"><span className="figure text-base text-ink">{fmtNum(kc)}</span> kcal</p>}
                    <button onClick={() => openAdd(sl)} aria-label={`Añadir a ${sl}`} title={`Añadir a ${sl}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-raised text-ink">
                      <Plus {...ICON} />
                    </button>
                  </div>
                  {list.length > 0 && (
                    <ul className="mt-2 divide-y divide-line border-t border-line">
                      {list.map((m) => mealRow(m))}
                    </ul>
                  )}
                </section>
              );
            })}
            <div className="flex flex-wrap gap-1">
              <button onClick={startManual} className="chip gap-1.5 bg-surface text-ink">
                <Pencil size={14} strokeWidth={1.75} aria-hidden /> Escribir una comida a mano
              </button>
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

        {/* ---------- Lateral: lo abierto (en el móvil, en lugar del día) y planificación ---------- */}
        <div ref={asideRef} className="min-w-0 scroll-mt-4 space-y-5">
          {aside?.kind === "add" && (
            <FoodPicker key={aside.slot} slot={aside.slot} onAdd={addFood} onRecipe={addRecipe}
              header={(create) => {
                const dishes = dayMeals.filter((m) => sameSlot(m.slot, aside.slot) && takesFoods(m));
                return (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <button onClick={() => setAside(null)} aria-label="Volver al día"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-muted">
                        <ChevronLeft {...ICON} />
                      </button>
                      <div className="min-w-0 flex-1">
                        <h2 className="text-lg font-bold leading-tight">Añadir a {aside.slot}</h2>
                        <p className="text-xs text-muted">
                          {weeks > 1 ? `Semana ${week} · ` : ""}Día {day}
                          {target ? (left < 0 ? ` · se pasa ${fmtNum(-left)} kcal` : ` · quedan ${fmtNum(left)} kcal`) : ` · ${fmtNum(tot("kcal"))} kcal`}
                        </p>
                      </div>
                      <button onClick={create} className="chip shrink-0 bg-surface text-ink">Crear alimento</button>
                    </div>
                    {dishes.length > 0 && (
                      <label className="flex items-center gap-2 text-xs text-muted">
                        Plato
                        <select value={aside.target ?? ""} onChange={(e) => setAside({ ...aside, target: e.target.value || null })}
                          className="field min-w-0 flex-1 py-2">
                          {dishes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                          <option value="">Plato nuevo</option>
                        </select>
                      </label>
                    )}
                  </div>
                );
              }} />
          )}

          {aside?.kind === "food" && openMeal && openItem && isFood(openItem) && (
            <FoodSheet key={`${aside.mealId}:${aside.index}`} food={ingredientFood(openItem)} initialGrams={openItem.qty}
              saving={saving} message={foodMsg} onClose={() => setAside(null)}
              onSave={(g) => void changeGrams(openMeal, aside.index, g)}
              onDelete={() => void removeFood(openMeal, aside.index)} deleteLabel="Quitar"
              deleteArmed={del.pending === `ing:${aside.mealId}:${aside.index}`} />
          )}

          {aside?.kind === "form" && (
          <section ref={formRef} className="card scroll-mt-4 space-y-3">
            <p className="eyebrow">
              {editing
                ? `Editar comida · ${weeks > 1 ? `semana ${editing.week || 1}, ` : ""}día ${editing.day}`
                : `Añadir comida ${weeks > 1 ? `a la semana ${week}, día ${day}` : `al día ${day}`}`}
            </p>
            <div className="flex gap-2">
              <select value={slot} onChange={(e) => setSlot(e.target.value)} aria-label="Momento"
                className="field w-auto bg-raised">
                {slots.map((s) => <option key={s}>{s}</option>)}
              </select>
              <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Nombre del plato" aria-label="Nombre del plato"
                className="field min-w-0 flex-1 bg-raised" />
            </div>
            {byFoods ? (
              <p className="text-xs text-muted">Los alimentos y los gramos se cambian en el día: toca uno en su franja.</p>
            ) : <>
            <MacroFields what="de la comida" values={[kcal, prot, fat, carbs]}
              onChange={(i, v) => [setKcal, setProt, setFat, setCarbs][i](v)} />
            <textarea value={ingredients} onChange={(e) => setIngredients(e.target.value)}
              placeholder={"Ingredientes (uno por línea):\n200 g lentejas\n100 g remolacha cocida"} rows={3}
              aria-label="Ingredientes" className="field bg-raised" />
            </>}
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
              <div className="flex gap-2">
                <button onClick={add} disabled={saving || photo.busy} className="btn-primary flex-1">
                  <Plus size={18} strokeWidth={2.25} aria-hidden /> {saving ? "Añadiendo…" : "Añadir comida"}
                </button>
                <button onClick={cancelEdit} className="chip bg-raised px-5 text-ink">Cancelar</button>
              </div>
            )}
          </section>
          )}

          <div className={`space-y-5 lg:block ${aside ? "hidden" : ""}`}>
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
      </div>
    </main>
  );
}
