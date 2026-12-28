"use client";

// Buscador de alimentos de la entrenadora (0025): historial, búsqueda (base
// propia + Open Food Facts + escáner), alimentos creados a mano y recetas. Lo
// usan Alimentos (solo apunta el uso), el día de la dieta y las recetas: con
// `onAdd`, Guardar añade el alimento donde diga quien lo llama.

import { useCallback, useEffect, useRef, useState } from "react";
import { Apple, Clock, Plus, ScanBarcode, Search, X } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { deleteRow } from "@/lib/deleteRow";
import { useConfirm } from "@/lib/useConfirm";
import BarcodeScanner from "@/components/BarcodeScanner";
import FoodSheet from "@/components/FoodSheet";
import MacroFields from "@/components/MacroFields";
import RecipeList from "@/components/RecipeList";
import { EmptyState, ICON, chip } from "@/components/ui";
import { demoFoods } from "@/lib/demo-data";
import {
  FOOD_SELECT, ensureSaved, fetchHistory, fetchMine, findByCode, foodTitle, isBarcode, lookupOff, macrosFor, per100Problem,
  rankFoods, registerUse, searchFoods, searchOff, searchWords, type Food, type FoodUse, type SavedFood,
} from "@/lib/foods";
import { parseNum } from "@/lib/numbers";
import { fmtNum } from "@/lib/progress";
import type { Recipe } from "@/lib/recipes";
import { normalize } from "@/lib/text";

type Tab = "historial" | "buscar" | "recetas";
const TABS: [Tab, string][] = [["historial", "Historial"], ["buscar", "Buscar alimentos"], ["recetas", "Recetas"]];

/** Panel abierto: ficha de un alimento o formulario (id null = nuevo). */
type Panel = { kind: "food"; food: Food; grams: number } | { kind: "form"; id: string | null };
type Fields = { name: string; brand: string; code: string | null; values: [string, string, string, string] };
type OffState = { status: "idle" | "loading" | "done" | "error"; foods: Food[]; error?: string };

const EMPTY: Fields = { name: "", brand: "", code: null, values: ["", "", "", ""] };
const OFF_IDLE: OffState = { status: "idle", foods: [] };
const DEFAULT_GRAMS = 100;
const field = (n: number) => String(Number(n)).replace(".", ",");

export default function FoodPicker({ slot = "", onAdd, onRecipe, header, wide }: {
  /** franja: primero lo usado en ella, y ahí se apunta el uso */
  slot?: string;
  /** añade el alimento (ya guardado en la base); devuelve el error a enseñar o null */
  onAdd?: (food: SavedFood, grams: number) => Promise<string | null>;
  /** con él sale la pestaña Recetas; devuelve el aviso a enseñar */
  onRecipe?: (r: Recipe) => Promise<string | null>;
  /** cabecera, con la acción de crear un alimento */
  header: (create: () => void) => React.ReactNode;
  /** dos columnas en escritorio: la lista y la ficha */
  wide?: boolean;
}) {
  const [me, setMe] = useState("");
  const [tab, setTab] = useState<Tab>("historial");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<FoodUse[]>([]);
  const [mine, setMine] = useState<SavedFood[]>([]);

  const [query, setQuery] = useState("");
  const [local, setLocal] = useState<{ q: string; foods: SavedFood[] }>({ q: "", foods: [] });
  const [off, setOff] = useState<OffState>(OFF_IDLE);
  const [scanning, setScanning] = useState(false);
  const [looking, setLooking] = useState(false);
  const request = useRef(0); // descarta respuestas de búsquedas ya superadas

  const [panel, setPanel] = useState<Panel | null>(null);
  const [form, setForm] = useState<Fields>(EMPTY);
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const del = useConfirm();
  const panelRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) {
      const d = demoFoods();
      setHistory(d.history); setMine(d.foods.filter((f) => f.source === "propio"));
      setLoading(false);
      return;
    }
    const { data } = await sb.auth.getSession();
    setMe(data.session?.user.id || "");
    const [h, m] = await Promise.all([fetchHistory(sb, slot), fetchMine(sb)]);
    setHistory(h.uses); setMine(m);
    setErr(h.error ? "No se pudo cargar la base de alimentos (¿falta la migración 0025?)." : null);
    setLoading(false);
  }, [slot]);
  useEffect(() => { void load(); }, [load]);

  /** Busca en la base propia (en demo, en los de ejemplo). */
  const searchLocal = useCallback(async (q: string) => {
    const sb = getSupabase();
    if (sb) return searchFoods(sb, q);
    const words = searchWords(q);
    const all = [...demoFoods().foods.filter((f) => f.source !== "propio"), ...mine];
    const hits = words.length ? all.filter((f) => words.every((w) => normalize(foodTitle(f)).includes(w))) : [];
    return { foods: rankFoods(hits, q), error: false };
  }, [mine]);

  // Base propia: mientras se teclea, con una pausa de 300 ms. Open Food Facts
  // NO: su API lo prohíbe (10 búsquedas/min); se consulta con Intro o el botón.
  useEffect(() => {
    const q = query.trim();
    const mineReq = ++request.current;
    setOff(OFF_IDLE);
    if (!q) return;
    const timer = setTimeout(async () => {
      const r = await searchLocal(q);
      if (request.current !== mineReq) return;
      setLocal({ q, foods: r.foods });
      if (r.error) setErr("No se pudo buscar en la base de alimentos.");
    }, 300);
    return () => clearTimeout(timer);
  }, [query, searchLocal]);

  // al abrir la ficha en el móvil (ocupa el sitio de la lista), se ve desde arriba
  useEffect(() => { if (panel) panelRef.current?.scrollIntoView({ block: "nearest" }); }, [panel]);

  function openFood(food: Food) {
    const used = food.id ? history.find((h) => h.food.id === food.id) : null;
    setMsg(null); setNotice(null);
    setPanel({ kind: "food", food, grams: used?.grams ?? DEFAULT_GRAMS });
  }

  function openForm(food: SavedFood | null, prefill: Partial<Fields> = {}) {
    setMsg(null); setNotice(null);
    setForm(food
      ? { name: food.name, brand: food.brand || "", code: food.source_ref,
          values: [field(food.kcal), field(food.protein_g), field(food.fat_g), field(food.carbs_g)] }
      : { ...EMPTY, ...prefill });
    setPanel({ kind: "form", id: food?.id ?? null });
  }

  function close() { setPanel(null); setMsg(null); }

  // ---------- Buscar ----------
  async function searchOnline() {
    const q = query.trim();
    if (isBarcode(q)) { void lookupCode(q); return; }
    if (q.length < 3 || off.status === "loading") return;
    const sb = getSupabase();
    if (!sb) { setOff({ status: "error", foods: [], error: "En la demo no se consulta Open Food Facts." }); return; }
    const req = request.current;
    setOff({ status: "loading", foods: [] });
    const r = await searchOff(sb, q);
    if (request.current !== req) return; // ha cambiado el texto mientras respondía
    setOff("error" in r ? { status: "error", foods: [], error: r.error } : { status: "done", foods: r.foods });
  }

  /** Código de barras: primero la base propia y después Open Food Facts; si no está, se crea a mano. */
  async function lookupCode(code: string) {
    setTab("buscar"); setNotice(null); setPanel(null);
    if (!isBarcode(code)) { setNotice(`"${code}" no es un código de barras de alimento.`); return; }
    const sb = getSupabase();
    if (!sb) {
      const hit = [...demoFoods().foods, ...mine].find((f) => f.source_ref === code);
      if (hit) openFood(hit); else setNotice("En la demo no se consulta Open Food Facts.");
      return;
    }
    setLooking(true);
    const saved = await findByCode(sb, code);
    const r = saved ? null : await lookupOff(sb, code);
    setLooking(false);
    if (saved) { openFood(saved); return; }
    if (!r) return;
    if ("error" in r) { setNotice(r.error); return; }
    if (r.food) { openFood(r.food); return; }
    openForm(null, { code, name: r.identity?.name || "", brand: r.identity?.brand || "" });
    setMsg(r.identity
      ? "Open Food Facts lo tiene, pero con los valores incompletos o mal. Cópialos de la etiqueta."
      : "Ese código no está en Open Food Facts. Créalo copiando la etiqueta.");
  }
  // el escáner se reinicia si cambia su callback: uno fijo que lee la función actual
  const lookupRef = useRef(lookupCode);
  useEffect(() => { lookupRef.current = lookupCode; });
  const onScan = useCallback((code: string) => { setScanning(false); void lookupRef.current(code); }, []);

  // ---------- Usar ----------
  /** Guarda el alimento donde toque y apunta su uso. Devuelve el error a enseñar o null. */
  async function use(food: Food, grams: number): Promise<string | null> {
    if (saving) return "Espera a que se guarde el anterior.";
    const FAILED = "No se pudo guardar. Inténtalo de nuevo.";
    const sb = getSupabase();
    setSaving(true); setMsg(null); setNotice(null);
    const saved = sb ? await ensureSaved(sb, me, food) : (food as SavedFood);
    let error = saved ? (await onAdd?.(saved, grams)) ?? null : FAILED;
    if (saved && !error) {
      if (sb) {
        // ya añadido a la comida: si solo falla el historial, no se da por fallido
        if (!(await registerUse(sb, me, saved, grams, slot)) && !onAdd) error = FAILED;
        else await load();
      } else {
        setHistory([{ food: saved, grams, last_used_at: new Date().toISOString() },
          ...history.filter((h) => h.food.id !== food.id)]);
      }
    }
    setSaving(false);
    if (!error) setNotice(`${onAdd ? "Añadido" : "Guardado en el historial"}: ${food.name} · ${fmtNum(grams)} g`);
    return error;
  }

  async function saveUse(food: Food, grams: number) {
    const error = await use(food, grams);
    if (error) { setMsg(error); return; }
    setPanel(null);
    setQuery("");
    setTab("historial");
  }

  async function quickAdd(h: FoodUse) {
    const error = await use(h.food, h.grams);
    if (error) setNotice(error);
  }

  async function addRecipe(r: Recipe) {
    if (saving || !onRecipe) return;
    setSaving(true); setNotice(null);
    setNotice(await onRecipe(r));
    setSaving(false);
  }

  // ---------- Mis alimentos ----------
  async function saveForm() {
    if (panel?.kind !== "form" || saving) return;
    setMsg(null);
    const name = form.name.trim();
    if (!name) { setMsg("Ponle nombre al alimento."); return; }
    const [kcal, protein_g, fat_g, carbs_g] = form.values.map(parseNum);
    if (kcal == null || protein_g == null || fat_g == null || carbs_g == null) {
      setMsg("Faltan valores: rellena los 4 (si no tiene, pon 0)."); return;
    }
    const macros = { kcal, protein_g, fat_g, carbs_g };
    if (Object.values(macros).some(Number.isNaN)) { setMsg("Revisa los valores: solo cifras, p. ej. 19,5."); return; }
    const problem = per100Problem(macros);
    if (problem) { setMsg(`${problem} Copia la columna "por 100 g" de la etiqueta.`); return; }

    const fields = { name, brand: form.brand.trim() || null, ...macros };
    const sb = getSupabase();
    let saved: SavedFood;
    if (!sb) {
      saved = { id: panel.id || `demo-${Date.now()}`, coach_id: null, source: "propio", source_ref: form.code, ...fields };
      setMine([...mine.filter((f) => f.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name, "es")));
      setHistory(history.map((h) => (h.food.id === saved.id ? { ...h, food: saved } : h)));
    } else {
      setSaving(true);
      const { data, error } = panel.id
        ? await sb.from("foods").update(fields).eq("id", panel.id).select(FOOD_SELECT).single()
        : await sb.from("foods").insert({ ...fields, coach_id: me, source: "propio", source_ref: form.code }).select(FOOD_SELECT).single();
      setSaving(false);
      if (error) { console.error("[Alimentos]", error); setMsg("No se pudo guardar el alimento."); return; }
      saved = data as SavedFood;
      setLocal((l) => ({ ...l, foods: l.foods.map((f) => (f.id === saved.id ? saved : f)) }));
      void load();
    }
    openFood(saved);
  }

  async function remove(food: SavedFood) {
    if (!del.confirm(food.id)) return;
    const sb = getSupabase();
    if (sb) {
      const failed = await deleteRow(sb, "foods", food.id);
      if (failed) { setMsg(failed); return; }
    }
    setMine(mine.filter((f) => f.id !== food.id));
    setHistory(history.filter((h) => h.food.id !== food.id));
    setLocal((l) => ({ ...l, foods: l.foods.filter((f) => f.id !== food.id) }));
    close();
    setNotice(`"${food.name}" borrado.`);
  }

  const q = query.trim();
  const savedCodes = new Set(local.foods.map((f) => f.source_ref).filter(Boolean));
  const offFoods = off.foods.filter((f) => !savedCodes.has(f.source_ref)); // los ya guardados salen arriba
  const own = panel?.kind === "food" && panel.food.id && panel.food.source === "propio" ? (panel.food as SavedFood) : null;

  return (
    <div className="space-y-6">
      {scanning && <BarcodeScanner onResult={onScan} onClose={() => setScanning(false)} />}

      {header(() => openForm(null))}

      {err && <p className="rounded-xl bg-danger/15 p-3 text-xs text-danger">{err}</p>}

      <div className={wide ? "grid gap-8 lg:grid-cols-[3fr_2fr] lg:items-start" : ""}>
        {/* ---------- Ficha o formulario (en el móvil, en lugar de la lista) ---------- */}
        {panel && (
          <div ref={panelRef} className={`scroll-mt-4 ${wide ? "lg:col-start-2 lg:row-start-1" : ""}`}>
            {panel.kind === "food" ? (
              <FoodSheet key={panel.food.id ?? panel.food.source_ref} food={panel.food} initialGrams={panel.grams}
                saving={saving} message={msg} onClose={close} onSave={(g) => void saveUse(panel.food, g)}
                onEdit={own ? () => openForm(own) : undefined}
                onDelete={own ? () => void remove(own) : undefined}
                deleteArmed={!!own && del.pending === own.id} />
            ) : (
              <form className="card space-y-3" aria-label={panel.id ? "Editar alimento" : "Crear alimento"}
                onSubmit={(e) => { e.preventDefault(); void saveForm(); }}>
                <div className="flex items-center justify-between gap-2">
                  <p className="eyebrow">{panel.id ? "Editar alimento" : "Crear alimento"}</p>
                  <button type="button" onClick={close} aria-label="Cerrar el formulario"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-muted">
                    <X size={18} strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
                <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus maxLength={200}
                  placeholder="Nombre" aria-label="Nombre del alimento" className="field bg-raised" />
                <input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} maxLength={100}
                  placeholder="Marca (opcional)" aria-label="Marca (opcional)" className="field bg-raised" />
                <p className="pt-1 text-xs text-muted">Por 100 g: copia esa columna de la etiqueta.</p>
                <MacroFields what="por 100 g" values={form.values}
                  onChange={(i, v) => setForm((f) => ({ ...f, values: f.values.map((x, k) => (k === i ? v : x)) as Fields["values"] }))} />
                {form.code && <p className="text-xs text-muted">Código de barras: {form.code}</p>}
                {msg && <p className="text-xs text-accent" role="status">{msg}</p>}
                <button type="submit" disabled={saving} className="btn-primary w-full">
                  {saving ? "Guardando…" : panel.id ? "Guardar cambios" : "Crear alimento"}
                </button>
              </form>
            )}
          </div>
        )}

        {/* ---------- Buscador, pestañas y listas ---------- */}
        <section className={`min-w-0 space-y-5 ${wide ? "lg:col-start-1 lg:row-start-1 lg:block" : ""} ${panel ? "hidden" : ""}`}>
          <form role="search" className="flex gap-2"
            onSubmit={(e) => { e.preventDefault(); setTab("buscar"); void searchOnline(); }}>
            <label className="relative block min-w-0 flex-1">
              <Search size={18} strokeWidth={1.75} aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
              <input value={query} type="search" enterKeyHint="search"
                onChange={(e) => { setQuery(e.target.value); setNotice(null); if (e.target.value.trim()) setTab("buscar"); }}
                placeholder="Buscar alimento o código" aria-label="Buscar alimento por nombre, marca o código de barras"
                className="field rounded-full pl-11" />
            </label>
            <button type="button" onClick={() => { setNotice(null); setScanning(true); }} aria-label="Escanear código de barras" title="Escanear código de barras"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface text-ink">
              <ScanBarcode {...ICON} />
            </button>
          </form>

          <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Secciones de alimentos">
            {TABS.filter(([key]) => key !== "recetas" || onRecipe).map(([key, label]) => (
              <button key={key} onClick={() => setTab(key)} aria-pressed={tab === key} className={chip(tab === key)}>{label}</button>
            ))}
          </div>

          <p role="status" className={notice || looking ? "text-xs text-accent" : "sr-only"}>
            {looking ? "Buscando el código…" : notice}
          </p>

          {tab === "historial" && (
            loading ? <p className="text-sm text-muted">Cargando…</p> : history.length === 0 ? (
              <EmptyState icon={Clock}>Aquí saldrán los alimentos que uses. Busca o escanea el primero.</EmptyState>
            ) : (
              <div>
                <p className="eyebrow border-b border-line pb-2">{slot ? `Usados en ${slot} y recientes` : "Usados recientemente"}</p>
                <ul className="divide-y divide-line">
                  {history.map((h) => (
                    <li key={h.food.id} className="flex items-center gap-2">
                      <button onClick={() => openFood(h.food)} className="min-w-0 flex-1 py-3 text-left">
                        <span className="block truncate text-sm font-medium">{foodTitle(h.food)}</span>
                        <span className="mt-0.5 block text-xs text-muted">
                          <span className="font-medium text-accent">{fmtNum(h.grams)} g</span> · {fmtNum(macrosFor(h.food, h.grams).kcal)} kcal
                        </span>
                      </button>
                      <button onClick={() => void quickAdd(h)} disabled={saving} title={onAdd ? "Añadir" : "Volver a usar"}
                        aria-label={`${onAdd ? "Añadir" : "Volver a usar"} ${foodTitle(h.food)}, ${fmtNum(h.grams)} gramos`}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface text-ink disabled:opacity-60">
                        <Plus {...ICON} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )
          )}

          {tab === "buscar" && (q ? (
            <div className="space-y-6">
              {!isBarcode(q) && (
                <FoodList title="En tu base" foods={local.foods} onOpen={openFood}
                  empty={local.q === q ? "Nada con ese nombre en tu base." : "Buscando…"} />
              )}
              {off.status === "done" ? (
                <FoodList title="Open Food Facts · España" foods={offFoods} onOpen={openFood}
                  empty="Ningún producto más con los 4 valores completos." />
              ) : (
                <div className="space-y-2">
                  <button onClick={() => void searchOnline()} disabled={off.status === "loading" || looking || q.length < 3}
                    className="chip min-h-11 w-full justify-center gap-1.5 bg-surface text-ink disabled:opacity-60">
                    <Search size={16} strokeWidth={1.75} aria-hidden />
                    {off.status === "loading" ? "Buscando…" : isBarcode(q) ? "Buscar este código" : "Buscar en Open Food Facts"}
                  </button>
                  {off.error && <p className="text-xs text-danger" role="alert">{off.error}</p>}
                </div>
              )}
            </div>
          ) : mine.length === 0 ? (
            <EmptyState icon={Apple}>Escribe un nombre, escanea un código o crea tu primer alimento.</EmptyState>
          ) : (
            <FoodList title="Mis alimentos" foods={mine} onOpen={openFood} empty="" />
          ))}

          {tab === "recetas" && <RecipeList onPick={(r) => void addRecipe(r)} disabled={saving} />}
        </section>
      </div>
    </div>
  );
}

/** Lista plana de alimentos con sus valores por 100 g. */
function FoodList({ title, foods, empty, onOpen }: {
  title: string; foods: Food[]; empty: string; onOpen: (f: Food) => void;
}) {
  return (
    <div>
      <p className="eyebrow border-b border-line pb-2">{title}</p>
      {foods.length === 0 ? <p className="py-3 text-sm text-muted">{empty}</p> : (
        <ul className="divide-y divide-line">
          {foods.map((f) => (
            <li key={f.id ?? f.source_ref}>
              <button onClick={() => onOpen(f)} className="w-full py-3 text-left">
                <span className="block truncate text-sm font-medium">{foodTitle(f)}</span>
                <span className="mt-0.5 block text-xs text-muted">
                  100 g · {fmtNum(Number(f.kcal))} kcal · P {fmtNum(Number(f.protein_g))} · G {fmtNum(Number(f.fat_g))} · C {fmtNum(Number(f.carbs_g))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
