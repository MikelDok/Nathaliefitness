"use client";

// Biblioteca de recetas de la entrenadora (0020): categorías propias con su
// orden y recetas hechas con alimentos en gramos, que se suman solos por
// ración (0030). Desde el día de la dieta se copian a las comidas.

import { useEffect, useRef, useState } from "react";
import {
  ArrowDown, ArrowUp, BookOpen, Check, ChevronLeft, Copy, Pencil, Plus, Search, X,
} from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { deleteRow } from "@/lib/deleteRow";
import { useConfirm } from "@/lib/useConfirm";
import DeleteButton from "@/components/DeleteButton";
import FoodPicker from "@/components/FoodPicker";
import FoodRows, { Figures } from "@/components/FoodRows";
import FoodSheet from "@/components/FoodSheet";
import MacroFields from "@/components/MacroFields";
import { DishThumb, PhotoField, usePhotoDraft } from "@/components/RecipePhoto";
import { EmptyState, ICON, PageHeader } from "@/components/ui";
import { dishTotals, ingredientFood, isFood, isFoodDish, perServing, toIngredient, type Ingredient } from "@/lib/ingredients";
import { parseNum, round1 } from "@/lib/numbers";
import { fmtNum } from "@/lib/progress";
import { demoRecipeLibrary } from "@/lib/demo-data";
import {
  RECIPE_SELECT, fetchLibrary, groupRecipes, normalize, removePhotoIfUnused, toLines,
  type Recipe, type RecipeCategory,
} from "@/lib/recipes";

/** Cifra de la base → texto del campo, con coma ("19,5"); null → vacío. */
const field = (n: number | null) => (n == null ? "" : String(Number(n)).replace(".", ","));
const MAX_SERVINGS = 50; // check de la 0030
const demoId = () => `demo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export default function Recetas() {
  const [cats, setCats] = useState<RecipeCategory[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [me, setMe] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const del = useConfirm();

  // categorías
  const [newCat, setNewCat] = useState("");
  const [catEdit, setCatEdit] = useState<{ id: string; name: string } | null>(null);
  const [catMsg, setCatMsg] = useState<string | null>(null);

  // ficha de receta: null = cerrada; id null = nueva
  const [form, setForm] = useState<{ id: string | null } | null>(null);
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [kcal, setKcal] = useState(""); const [prot, setProt] = useState("");
  const [fat, setFat] = useState(""); const [carbs, setCarbs] = useState("");
  const [ingredients, setIngredients] = useState(""); // solo recetas escritas a mano
  const [foods, setFoods] = useState<Ingredient[]>([]); // cantidades de la receta entera
  const [servings, setServings] = useState("1");
  // receta escrita a mano (guardada desde una comida antigua): macros y texto, como en el día
  const [manual, setManual] = useState(false);
  // abierto en lugar de la ficha: el buscador o un alimento (su posición)
  const [sub, setSub] = useState<"add" | number | null>(null);
  const [instructions, setInstructions] = useState("");
  const photo = usePhotoDraft();
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  const subRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (sub !== null) subRef.current?.scrollIntoView({ block: "start" }); }, [sub]);

  async function load() {
    const sb = getSupabase();
    if (!sb) {
      // demo: biblioteca de ejemplo en memoria (solo la primera vez)
      if (loading) { const d = demoRecipeLibrary(); setCats(d.categories); setRecipes(d.recipes); setLoading(false); return d.recipes; }
      return;
    }
    const { data: u } = await sb.auth.getUser();
    setMe(u.user?.id || "");
    const lib = await fetchLibrary(sb);
    setCats(lib.categories); setRecipes(lib.recipes);
    setErr(lib.error ? "No se pudo cargar la biblioteca (¿falta la migración 0020?)." : null);
    setLoading(false);
    return lib.recipes;
  }
  // ?receta=… abre esa receta (desde la pestaña Recetas de Alimentos)
  useEffect(() => {
    void load().then((list) => {
      const wanted = new URLSearchParams(window.location.search).get("receta");
      const hit = wanted && (list ?? []).find((x) => x.id === wanted);
      if (hit) open(hit);
    }); /* eslint-disable-next-line */ }, []);

  const count = (catId: string) => recipes.filter((r) => r.category_id === catId).length;

  // ---------- Categorías ----------
  async function addCat() {
    setCatMsg(null);
    const n = newCat.trim();
    if (!n) return;
    const position = Math.max(0, ...cats.map((c) => c.position)) + 1;
    const sb = getSupabase();
    if (!sb) { setCats([...cats, { id: demoId(), name: n, position }]); setNewCat(""); return; }
    const { error } = await sb.from("recipe_categories").insert({ coach_id: me, name: n, position });
    if (error) { console.error("[Recetas]", error); setCatMsg("No se pudo crear la categoría."); return; }
    setNewCat("");
    void load();
  }

  async function renameCat() {
    if (!catEdit) return;
    const n = catEdit.name.trim();
    if (!n) { setCatMsg("La categoría necesita un nombre."); return; }
    const sb = getSupabase();
    if (!sb) { setCats(cats.map((c) => (c.id === catEdit.id ? { ...c, name: n } : c))); setCatEdit(null); return; }
    const { error } = await sb.from("recipe_categories").update({ name: n }).eq("id", catEdit.id);
    if (error) { console.error("[Recetas]", error); setCatMsg("No se pudo renombrar."); return; }
    setCatEdit(null);
    void load();
  }

  /** Sube o baja una categoría y renumera 1..n (solo actualiza las que cambian). */
  async function moveCat(i: number, dir: -1 | 1) {
    const j = i + dir;
    if (j < 0 || j >= cats.length) return;
    const list = [...cats];
    [list[i], list[j]] = [list[j], list[i]];
    const changed = list.map((c, k) => ({ ...c, position: k + 1 })).filter((c, k) => cats[k]?.id !== c.id || cats[k].position !== c.position);
    const next = list.map((c, k) => ({ ...c, position: k + 1 }));
    setCats(next);
    const sb = getSupabase();
    if (!sb) return;
    const results = await Promise.all(changed.map((c) =>
      sb.from("recipe_categories").update({ position: c.position }).eq("id", c.id)));
    if (results.some((r) => r.error)) setCatMsg("No se pudo guardar el orden.");
    void load();
  }

  async function removeCat(c: RecipeCategory) {
    if (!del.confirm(`cat:${c.id}`)) return;
    setCatMsg(null);
    const sb = getSupabase();
    if (!sb) {
      setCats(cats.filter((x) => x.id !== c.id));
      setRecipes(recipes.map((r) => (r.category_id === c.id ? { ...r, category_id: null } : r)));
    } else {
      const failed = await deleteRow(sb, "recipe_categories", c.id);
      if (failed) { setCatMsg(failed); return; }
      void load();
    }
    if (categoryId === c.id) setCategoryId("");
    if (count(c.id) > 0) setCatMsg(`"${c.name}" borrada: sus recetas quedan en Sin categoría.`);
  }

  // ---------- Ficha de receta ----------
  function fill(r: Recipe | null) {
    setName(r?.name || "");
    setCategoryId(r?.category_id || "");
    setKcal(field(r?.kcal ?? null)); setProt(field(r?.protein_g ?? null));
    setFat(field(r?.fat_g ?? null)); setCarbs(field(r?.carbs_g ?? null));
    const byHand = !!r && !isFoodDish(r.ingredients) && (!!r.ingredients?.length || r.kcal != null);
    setManual(byHand);
    setIngredients(byHand ? (r.ingredients || []).join("\n") : "");
    setFoods(byHand ? [] : r?.ingredients || []);
    setServings(String(r?.servings ?? 1));
    setSub(null);
    setInstructions(r?.instructions || "");
    photo.reset(r?.photo_url ?? null);
  }

  function open(r: Recipe | null) {
    setMsg(null);
    setForm({ id: r?.id ?? null });
    fill(r);
    if (!r) setCategoryId(cats[0]?.id || "");
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      nameRef.current?.focus({ preventScroll: true });
    });
  }

  function close() { setForm(null); setMsg(null); fill(null); }

  async function save() {
    if (!form) return;
    setMsg(null);
    if (!name.trim()) { setMsg("Ponle nombre a la receta."); return; }
    if (!portions) { setMsg(`Raciones: un número entero entre 1 y ${MAX_SERVINGS}.`); return; }
    if (!manual && !foods.length) { setMsg("Añade al menos un alimento."); return; }
    const [k, p, f, c] = [kcal, prot, fat, carbs].map(parseNum);
    if (manual && [k, p, f, c].some((n) => Number.isNaN(n))) { setMsg("Revisa las macros: solo cifras, p. ej. 19,5."); return; }
    const sb = getSupabase();
    setSaving(true);
    const ph = await photo.commit(sb, me);
    if ("error" in ph) { setSaving(false); return; }
    const old = form.id ? recipes.find((r) => r.id === form.id) : null;
    const fields = {
      name: name.trim(), category_id: categoryId || null,
      servings: portions,
      ...(manual ? { kcal: k, protein_g: p, fat_g: f, carbs_g: c } : totals),
      ingredients: manual ? toLines(ingredients) : foods, instructions: instructions.trim() || null,
      photo_url: ph.url,
    };
    if (!sb) {
      const saved: Recipe = { id: form.id || demoId(), ...fields };
      setRecipes(form.id ? recipes.map((r) => (r.id === form.id ? saved : r)) : [...recipes, saved]);
      setSaving(false);
      setForm({ id: saved.id }); photo.reset(saved.photo_url);
      setMsg("Receta guardada.");
      return;
    }
    const res = form.id
      ? await sb.from("recipes").update(fields).eq("id", form.id).select(RECIPE_SELECT).single()
      : await sb.from("recipes").insert({ coach_id: me, ...fields }).select(RECIPE_SELECT).single();
    setSaving(false);
    if (res.error) {
      console.error("[Recetas]", res.error);
      if (ph.uploaded) void removePhotoIfUnused(sb, ph.url); // la foto nueva no la usa nadie
      setMsg(res.error.code === "PGRST204" ? "No se pudo guardar (falta la migración 0030)." : "No se pudo guardar la receta.");
      return;
    }
    // la foto anterior solo se borra si ninguna comida ni receta la usa (policy de la 0020)
    if (old?.photo_url && old.photo_url !== ph.url) void removePhotoIfUnused(sb, old.photo_url);
    const saved = res.data as Recipe;
    setForm({ id: saved.id }); photo.reset(saved.photo_url);
    setMsg("Receta guardada.");
    void load();
  }

  /** Copia la receta guardada (misma foto: el archivo no se duplica) y abre la copia. */
  async function duplicate() {
    const r = recipes.find((x) => x.id === form?.id);
    if (!r) return;
    setMsg(null);
    const { id: _id, ...rest } = r;
    void _id;
    const copy = { ...rest, name: `${r.name} (copia)` };
    const sb = getSupabase();
    if (!sb) {
      const saved = { id: demoId(), ...copy };
      setRecipes([...recipes, saved]); open(saved); setMsg("Copia creada: cámbiale lo que quieras.");
      return;
    }
    const { data, error } = await sb.from("recipes").insert({ coach_id: me, ...copy }).select(RECIPE_SELECT).single();
    if (error) { console.error("[Recetas]", error); setMsg("No se pudo duplicar."); return; }
    await load();
    open(data as Recipe);
    setMsg("Copia creada: cámbiale lo que quieras.");
  }

  async function remove() {
    const r = recipes.find((x) => x.id === form?.id);
    if (!r || !del.confirm(`rec:${r.id}`)) return;
    const sb = getSupabase();
    if (!sb) { setRecipes(recipes.filter((x) => x.id !== r.id)); close(); return; }
    const failed = await deleteRow(sb, "recipes", r.id);
    if (failed) { setMsg(failed); return; }
    // los planes que la usaron tienen su propia copia; la foto se queda si alguna comida la usa
    void removePhotoIfUnused(sb, r.photo_url);
    close();
    void load();
  }

  // totales de UNA ración, los mismos que llevará la comida al añadirla a un día
  const portions = /^\d{1,2}$/.test(servings.trim()) && +servings >= 1 && +servings <= MAX_SERVINGS ? +servings : null;
  const totals = dishTotals(perServing(foods, portions ?? 1));
  const item = typeof sub === "number" ? foods[sub] : undefined;

  if (loading) return <p className="text-sm text-muted">Cargando…</p>;

  const q = normalize(query.trim());
  const groups = groupRecipes(cats, q ? recipes.filter((r) => normalize(r.name).includes(q)) : recipes);
  const editingRecipe = form?.id ? recipes.find((r) => r.id === form.id) : null;

  return (
    <main className="space-y-7">
      <PageHeader eyebrow="Nutrición" title="Recetas"
        right={
          <button onClick={() => open(null)} className="chip mt-1 shrink-0 gap-1.5 bg-surface text-ink">
            <Plus size={16} strokeWidth={1.75} aria-hidden /> Nueva receta
          </button>
        }>
        Tu biblioteca para montar los planes. Al añadir una receta a un plan se copia una ración: cambiarla después no toca los planes.
      </PageHeader>

      {err && <p className="rounded-xl bg-danger/15 p-3 text-xs text-danger">{err}</p>}

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr] lg:items-start">
        {/* ---------- Ficha (arriba en el móvil al abrirla) ---------- */}
        {form && sub === "add" && (
          <div ref={subRef} className="scroll-mt-4 lg:col-start-2 lg:row-start-1">
            <FoodPicker
              onAdd={async (food, grams) => { setFoods((l) => [...l, toIngredient(food, grams)]); setMsg(null); return null; }}
              header={(create) => (
                <div className="flex items-center gap-3">
                  <button onClick={() => setSub(null)} aria-label="Volver a la receta"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-muted">
                    <ChevronLeft {...ICON} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-lg font-bold leading-tight">Añadir a la receta</h2>
                    <p className="truncate text-xs text-muted">{name.trim() || "Nueva receta"} · {foods.length} {foods.length === 1 ? "alimento" : "alimentos"}</p>
                  </div>
                  <button onClick={create} className="chip shrink-0 bg-surface text-ink">Crear alimento</button>
                </div>
              )} />
          </div>
        )}
        {form && typeof sub === "number" && item && isFood(item) && (
          <div ref={subRef} className="scroll-mt-4 lg:col-start-2 lg:row-start-1">
            <FoodSheet key={sub} food={ingredientFood(item)} initialGrams={item.qty} saving={false} message={null}
              onClose={() => setSub(null)}
              onSave={(g) => { setFoods(foods.map((i, k) => (k === sub && isFood(i) ? { ...i, qty: round1(g) } : i))); setMsg(null); setSub(null); }}
              onDelete={() => { if (del.confirm(`ing:${sub}`)) { setFoods(foods.filter((_, k) => k !== sub)); setMsg(null); setSub(null); } }}
              deleteLabel="Quitar" deleteArmed={del.pending === `ing:${sub}`} />
          </div>
        )}
        {form && sub === null && (
          <section ref={formRef} className="card scroll-mt-4 space-y-3 lg:col-start-2 lg:row-start-1"
            aria-label={form.id ? "Editar receta" : "Nueva receta"}>
            <div className="flex items-center justify-between gap-2">
              <p className="eyebrow">{form.id ? "Editar receta" : "Nueva receta"}</p>
              <button onClick={close} aria-label="Cerrar la ficha" className="flex h-8 w-8 items-center justify-center rounded-full text-muted">
                <X size={18} strokeWidth={1.75} aria-hidden />
              </button>
            </div>
            {!manual && (
              <div className="space-y-2 border-b border-line pb-3">
                <p className="text-xs text-muted">Por ración</p>
                <Figures cells={[["Calorías", fmtNum(totals.kcal)], ["Prot", fmtNum(totals.protein_g)], ["Grasa", fmtNum(totals.fat_g)], ["Carbh", fmtNum(totals.carbs_g)]]} />
              </div>
            )}
            <input ref={nameRef} value={name} onChange={(e) => setName(e.target.value)}
              placeholder="Nombre de la receta" aria-label="Nombre de la receta" className="field bg-raised" />
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} aria-label="Categoría"
              className="field bg-raised">
              <option value="">Sin categoría</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {manual ? (
              <>
                <MacroFields what="de la receta" values={[kcal, prot, fat, carbs]}
                  onChange={(i, v) => [setKcal, setProt, setFat, setCarbs][i](v)} />
                <textarea value={ingredients} onChange={(e) => setIngredients(e.target.value)}
                  placeholder={"Ingredientes (uno por línea):\n120 g pan\n80 g jamón serrano"} rows={4}
                  aria-label="Ingredientes" className="field bg-raised" />
              </>
            ) : (
              <>
                <label className="flex items-center justify-between gap-3 text-sm">
                  Raciones que salen
                  <input value={servings} onChange={(e) => setServings(e.target.value)} onFocus={(e) => e.target.select()}
                    type="text" inputMode="numeric" aria-invalid={!portions} className="field figure w-20 bg-raised text-center" />
                </label>
                <div>
                  <p className="eyebrow border-b border-line pb-2">Ingredientes{portions && portions > 1 ? ` · para ${portions} raciones` : ""}</p>
                  <FoodRows ingredients={foods} onOpen={setSub} />
                  <button onClick={() => setSub("add")} className="chip mt-2 w-full justify-center gap-1.5 bg-raised text-ink">
                    <Plus size={16} strokeWidth={1.75} aria-hidden /> Añadir alimento
                  </button>
                </div>
              </>
            )}
            <textarea value={instructions} onChange={(e) => setInstructions(e.target.value)}
              placeholder="Instrucciones (opcional)" rows={3} aria-label="Instrucciones" className="field bg-raised" />
            <PhotoField draft={photo} alt={name} />
            {msg && <p className="text-xs text-accent" role="status">{msg}</p>}
            <button onClick={save} disabled={saving || photo.busy} className="btn-primary w-full">
              {saving ? "Guardando…" : form.id ? "Guardar cambios" : "Guardar receta"}
            </button>
            {editingRecipe && (
              <div className="flex items-center justify-between gap-2">
                <button onClick={duplicate} className="chip gap-1.5 bg-raised text-ink">
                  <Copy size={14} strokeWidth={1.75} aria-hidden /> Duplicar receta
                </button>
                <DeleteButton armed={del.pending === `rec:${editingRecipe.id}`} onClick={remove}
                  label={`Borrar la receta ${editingRecipe.name}`} />
              </div>
            )}
          </section>
        )}

        {/* ---------- Lista ---------- */}
        <section className={`min-w-0 space-y-5 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:block ${sub !== null ? "hidden" : ""}`}>
          <label className="relative block">
            <Search size={18} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} type="search"
              placeholder="Buscar receta" aria-label="Buscar receta por nombre" className="field pl-11" />
          </label>
          {recipes.length === 0 ? (
            <EmptyState icon={BookOpen}>Aún no hay recetas. Crea la primera o guárdala desde un plan.</EmptyState>
          ) : groups.length === 0 ? (
            <p className="text-sm text-muted">Ninguna receta se llama así.</p>
          ) : (
            groups.map((g) => (
              <div key={g.category?.id ?? "none"}>
                <p className="eyebrow border-b border-line pb-2">
                  {g.category?.name ?? "Sin categoría"} · {g.recipes.length}
                </p>
                <ul className="divide-y divide-line">
                  {g.recipes.map((r) => (
                    <li key={r.id}>
                      <button onClick={() => open(r)} aria-current={form?.id === r.id ? "true" : undefined}
                        className="flex w-full items-center gap-3 py-2.5 text-left">
                        <DishThumb url={r.photo_url} alt="" />
                        <span className="min-w-0 flex-1">
                          <span className={`block truncate text-sm font-medium ${form?.id === r.id ? "text-accent" : ""}`}>{r.name}</span>
                          <span className="mt-0.5 block text-xs text-muted">
                            {r.kcal != null ? `${fmtNum(Number(r.kcal))} kcal por ración` : "Sin kcal"}
                          </span>
                        </span>
                        <Pencil size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>

        {/* ---------- Categorías ---------- */}
        <section className={`card space-y-3 lg:col-start-2 lg:block ${sub !== null ? "hidden" : ""}`} aria-label="Categorías">
          <p className="eyebrow">Categorías</p>
          <div className="flex gap-2">
            <input value={newCat} onChange={(e) => setNewCat(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void addCat(); }}
              placeholder="Nueva categoría" aria-label="Nombre de la nueva categoría"
              className="field min-w-0 flex-1 bg-raised" />
            <button onClick={addCat} aria-label="Añadir categoría"
              className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-ink text-bg">
              <Plus size={20} strokeWidth={2} aria-hidden />
            </button>
          </div>
          {catMsg && <p className="text-xs text-accent" role="status">{catMsg}</p>}
          {cats.length === 0 ? (
            <p className="text-xs text-muted">Sin categorías. Las recetas sin categoría salen al final de la lista.</p>
          ) : (
            <ul className="divide-y divide-line">
              {cats.map((c, i) => (
                <li key={c.id} className="flex items-center gap-1 py-1.5">
                  {catEdit?.id === c.id ? (
                    <>
                      <input value={catEdit.name} autoFocus aria-label={`Nuevo nombre de ${c.name}`}
                        onChange={(e) => setCatEdit({ id: c.id, name: e.target.value })}
                        onKeyDown={(e) => { if (e.key === "Enter") void renameCat(); if (e.key === "Escape") setCatEdit(null); }}
                        className="field min-w-0 flex-1 bg-raised py-2" />
                      <button onClick={renameCat} aria-label="Guardar nombre" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-accent">
                        <Check {...ICON} />
                      </button>
                      <button onClick={() => setCatEdit(null)} aria-label="Cancelar" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted">
                        <X {...ICON} />
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {c.name} <span className="text-xs text-muted">· {count(c.id)}</span>
                      </span>
                      <button onClick={() => moveCat(i, -1)} disabled={i === 0} aria-label={`Subir ${c.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink disabled:opacity-30">
                        <ArrowUp {...ICON} />
                      </button>
                      <button onClick={() => moveCat(i, 1)} disabled={i === cats.length - 1} aria-label={`Bajar ${c.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink disabled:opacity-30">
                        <ArrowDown {...ICON} />
                      </button>
                      <button onClick={() => { setCatMsg(null); setCatEdit({ id: c.id, name: c.name }); }} aria-label={`Renombrar ${c.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink">
                        <Pencil {...ICON} />
                      </button>
                      <DeleteButton armed={del.pending === `cat:${c.id}`} onClick={() => removeCat(c)}
                        label={`Borrar la categoría ${c.name}`} />
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted">Al borrar una categoría, sus recetas quedan en Sin categoría.</p>
        </section>
      </div>
    </main>
  );
}
