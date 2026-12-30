"use client";

// Todas las plantillas en un sitio: entreno (programs con is_template) y
// nutrición (meal_plans sin clienta). Desde aquí se abren, se renombran, se
// duplican, se borran y se cargan a una clienta (se copian y la copia queda
// activa). La lógica está en src/lib/programs.ts y src/lib/mealPlans.ts.

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Copy, FileDown, FileUp, LayoutTemplate, Pencil, Plus, Search, SquarePen, UserPlus } from "lucide-react";
import DeleteButton from "@/components/DeleteButton";
import { EmptyState, ICON, PageHeader, chip } from "@/components/ui";
import { isNew } from "@/lib/dates";
import { deleteRow } from "@/lib/deleteRow";
import { DEMO_CLIENTS, DEMO_PROGRAM_TEMPLATES, demoMealPlans } from "@/lib/demo-data";
import { GOALS, PLAN_SELECT, activatePlan, copyPlan, deletePlan, goalLabel, type PlanSummary } from "@/lib/mealPlans";
import { activateProgram, copyProgram } from "@/lib/programs";
import { fmtNum } from "@/lib/progress";
import { getSupabase } from "@/lib/supabase";
import { normalize } from "@/lib/text";
import { useConfirm } from "@/lib/useConfirm";

type Kind = "entreno" | "nutricion";
type Client = { id: string; full_name: string };
type Template = { kind: Kind; id: string; title: string; summary: string; goal: string | null; created_at: string };
type ProgramRow = { id: string; title: string; weeks: number; days_per_week: number; created_at: string };

const KINDS: Record<Kind, { table: string; editor: string; thing: string; empty: string }> = {
  entreno: {
    table: "programs", editor: "/coach/programas", thing: "programa",
    empty: "Aquí estarán tus plantillas de entreno: las montas una vez y las cargas a cada clienta. Crea una o sube un documento.",
  },
  nutricion: {
    table: "meal_plans", editor: "/coach/nutricion", thing: "plan de comidas",
    empty: "Aquí estarán tus plantillas de nutrición: las montas una vez y las cargas a cada clienta. Crea una o sube un documento.",
  },
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const fromProgram = (p: ProgramRow): Template => ({
  kind: "entreno", id: p.id, title: p.title, goal: null, created_at: p.created_at,
  summary: `${plural(p.weeks, "semana", "semanas")} · ${plural(p.days_per_week, "día", "días")}/semana`,
});
const fromPlan = (p: PlanSummary): Template => ({
  kind: "nutricion", id: p.id, title: p.title, goal: p.goal, created_at: p.created_at,
  summary: [
    goalLabel(p.goal) ?? "Sin objetivo", plural(p.weeks, "semana", "semanas"),
    p.kcal_target != null ? `${fmtNum(Number(p.kcal_target))} kcal` : null,
  ].filter(Boolean).join(" · "),
});
const created = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });

// useSearchParams en una página estática necesita Suspense
export default function Page() {
  return <Suspense><Plantillas /></Suspense>;
}

function Plantillas() {
  const router = useRouter();
  // la pestaña va en la dirección: al volver del editor se sigue en la misma
  const kind: Kind = useSearchParams().get("tab") === "nutricion" ? "nutricion" : "entreno";
  const [items, setItems] = useState<Template[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [me, setMe] = useState("");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ text: string; client?: Client } | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [goal, setGoal] = useState("");
  const del = useConfirm();

  const [creating, setCreating] = useState<{ kind: Kind; title: string; weeks: string; days: string; goal: string } | null>(null);
  // panel abierto en una tarjeta: renombrar o cargar a una clienta
  const [panel, setPanel] = useState<{ id: string; mode: "rename" | "load"; title: string; clientId: string } | null>(null);

  async function load() {
    const sb = getSupabase();
    if (!sb) {
      setItems([...DEMO_PROGRAM_TEMPLATES.map(fromProgram), ...demoMealPlans().filter((p) => !p.client_id).map(fromPlan)]);
      setClients(DEMO_CLIENTS); setLoading(false);
      return;
    }
    const { data: u } = await sb.auth.getUser();
    if (!u.user) { setLoading(false); return; }
    setMe(u.user.id);
    const [pr, mp, cl] = await Promise.all([
      sb.from("programs").select("id,title,weeks,days_per_week,created_at").eq("is_template", true).order("created_at", { ascending: false }),
      sb.from("meal_plans").select(PLAN_SELECT).is("client_id", null).order("created_at", { ascending: false }),
      sb.from("profiles").select("id,full_name").eq("coach_id", u.user.id).eq("role", "client").order("full_name"),
    ]);
    const error = pr.error ?? mp.error ?? cl.error;
    if (error) {
      console.error("[Plantillas]", error);
      setMsg({ text: `No se han podido cargar ${pr.error || mp.error ? "todas las plantillas" : "tus clientas"}. Recarga la página.` });
    }
    setItems([...((pr.data as ProgramRow[]) || []).map(fromProgram), ...((mp.data as PlanSummary[]) || []).map(fromPlan)]);
    setClients(cl.data || []);
    setLoading(false);
  }
  useEffect(() => { void load(); }, []);

  async function create() {
    if (!creating) return;
    const title = creating.title.trim();
    if (!title) { setMsg({ text: "Ponle un nombre a la plantilla." }); return; }
    const sb = getSupabase();
    if (!sb) { setMsg({ text: "En la demo no se crean plantillas." }); return; }
    if (!me) { setMsg({ text: "Inicia sesión como entrenadora para crear." }); return; }
    const int = (v: string, max: number) => Math.min(max, Math.max(1, Math.round(+v) || 1));
    setMsg(null); setBusy(true);
    const { data, error } = await sb.from(KINDS[creating.kind].table).insert(creating.kind === "entreno"
      ? { coach_id: me, client_id: null, is_template: true, title, weeks: int(creating.weeks, 12), days_per_week: int(creating.days, 7) }
      : { coach_id: me, client_id: null, title, weeks: int(creating.weeks, 4), goal: creating.goal || null }).select("id").single();
    if (error || !data) {
      console.error("[Plantillas]", error);
      setBusy(false); setMsg({ text: "No se pudo crear la plantilla." });
      return;
    }
    router.push(`${KINDS[creating.kind].editor}/${data.id}?from=plantillas`); // el botón sigue bloqueado: no se crea dos veces
  }

  /** Copia (plantilla o de una clienta) con la función de cada tipo. */
  const copy = (sb: NonNullable<ReturnType<typeof getSupabase>>, t: Template, clientId: string | null, title: string) =>
    (t.kind === "entreno" ? copyProgram : copyPlan)(sb, t.id, clientId, title);

  async function duplicate(t: Template) {
    const title = `${t.title} (copia)`;
    const sb = getSupabase();
    setMsg(null);
    if (!sb) { setItems([{ ...t, id: `demo-${Date.now()}`, title, created_at: new Date().toISOString() }, ...items]); return; }
    setBusy(true);
    const r = await copy(sb, t, null, title);
    if (!("error" in r)) await load();
    setBusy(false);
    setMsg({ text: "error" in r ? r.error : `“${title}” creada.` });
  }

  async function rename(t: Template) {
    const title = panel?.title.trim();
    if (!title) { setMsg({ text: "Ponle un nombre a la plantilla." }); return; }
    const sb = getSupabase();
    setMsg(null);
    if (sb) {
      setBusy(true);
      // con 0 filas la RLS no da error: se comprueba que ha cambiado
      const { data, error } = await sb.from(KINDS[t.kind].table).update({ title }).eq("id", t.id).select("id");
      setBusy(false);
      if (error || !data?.length) {
        console.error("[Plantillas]", error);
        setMsg({ text: "No se pudo cambiar el nombre. Recarga la página e inténtalo de nuevo." });
        return;
      }
    }
    setItems(items.map((x) => (x.id === t.id ? { ...x, title } : x)));
    setPanel(null);
  }

  /** Copia la plantilla a la clienta y deja la copia como su programa o plan activo. */
  async function loadToClient(t: Template) {
    const client = clients.find((c) => c.id === panel?.clientId);
    if (!panel || !client) { setMsg({ text: "Elige una clienta." }); return; }
    const sb = getSupabase();
    if (!sb) { setPanel(null); setMsg({ text: "En la demo no se carga: se copiaría y quedaría activa." }); return; }
    const { thing, editor } = KINDS[t.kind];
    setMsg(null); setBusy(true);
    const r = await copy(sb, t, client.id, panel.title.trim() || t.title);
    const active = !("error" in r) && await (t.kind === "entreno" ? activateProgram : activatePlan)(sb, r.id);
    setBusy(false);
    if ("error" in r) { setMsg({ text: r.error }); return; }
    setPanel(null);
    setMsg({
      client,
      text: active
        ? `“${t.title}” cargada: ya es el ${thing} activo de ${client.full_name}.`
        : `“${t.title}” se ha copiado a ${client.full_name}, pero no se pudo activar. Actívala desde ${editor === "/coach/programas" ? "Programas" : "Nutrición"}, sin volver a cargarla.`,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function remove(t: Template) {
    if (!del.confirm(t.id)) return;
    setMsg(null);
    const sb = getSupabase();
    if (sb) {
      setBusy(true);
      const failed = t.kind === "entreno" ? await deleteRow(sb, "programs", t.id) : await deletePlan(sb, t.id);
      setBusy(false);
      if (failed) { setMsg({ text: failed }); return; }
    }
    setItems(items.filter((x) => x.id !== t.id));
    setMsg({ text: `“${t.title}” borrada. Las copias de tus clientas siguen igual.` });
  }

  const openPanel = (t: Template, mode: "rename" | "load") =>
    setPanel(panel?.id === t.id && panel.mode === mode ? null : { id: t.id, mode, title: t.title, clientId: "" });
  const openCreate = (k: Kind) => {
    setMsg(null);
    setCreating(creating?.kind === k ? null : { kind: k, title: "", weeks: k === "entreno" ? "4" : "1", days: "3", goal: "" });
  };

  const mine = items.filter((t) => t.kind === kind);
  const shown = mine.filter((t) => normalize(t.title).includes(normalize(query.trim())) && (kind === "entreno" || !goal || t.goal === goal));
  const count = (k: Kind) => items.filter((t) => t.kind === k).length;

  return (
    <main className="space-y-7">
      <PageHeader eyebrow="Entreno y nutrición" title="Plantillas">
        Cárgalas a una clienta y se copian: cambiar la plantilla después no toca lo que ya tienen.
      </PageHeader>

      <div className="flex flex-wrap gap-2">
        {([["entreno", "Nueva plantilla de entreno"], ["nutricion", "Nueva plantilla de nutrición"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => openCreate(k)} aria-expanded={creating?.kind === k}
            className={`chip gap-1.5 ${creating?.kind === k ? "chip-active" : "bg-surface text-ink"}`}>
            <Plus size={16} strokeWidth={1.75} aria-hidden /> {label}
          </button>
        ))}
        <Link href="/coach/importar?from=plantillas" className="chip gap-1.5 bg-surface text-ink">
          <FileUp size={16} strokeWidth={1.75} aria-hidden /> Subir documento
        </Link>
      </div>

      {creating && (
        <form className="card max-w-xl space-y-3" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <p className="eyebrow">Nueva plantilla de {creating.kind === "entreno" ? "entreno" : "nutrición"}</p>
          <input value={creating.title} onChange={(e) => setCreating({ ...creating, title: e.target.value })} autoFocus
            placeholder={creating.kind === "entreno" ? "Nombre (p. ej. Fuerza · 3 días)" : "Nombre (p. ej. Definición)"}
            aria-label="Nombre de la plantilla" className="field bg-raised" />
          <div className="grid grid-cols-2 gap-2">
            <NumberField label="Semanas" max={creating.kind === "entreno" ? 12 : 4} value={creating.weeks}
              onChange={(weeks) => setCreating({ ...creating, weeks })} />
            {creating.kind === "entreno" ? (
              <NumberField label="Días/semana" max={7} value={creating.days} onChange={(days) => setCreating({ ...creating, days })} />
            ) : (
              <select value={creating.goal} onChange={(e) => setCreating({ ...creating, goal: e.target.value })} aria-label="Objetivo"
                className="field bg-raised">
                <option value="">Sin objetivo</option>
                {GOALS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
              </select>
            )}
          </div>
          <button type="submit" disabled={busy} className="btn-primary w-full">{busy ? "Creando…" : "Crear y abrir editor"}</button>
        </form>
      )}

      {msg && (
        <p role="status" className="rounded-xl bg-accent/15 p-3 text-xs">
          {msg.text}
          {msg.client && <> <Link href={`/coach/clientes/${msg.client.id}`} className="font-medium text-accent underline">Ver la ficha de {msg.client.full_name}</Link></>}
        </p>
      )}

      <div className="space-y-3">
        <nav className="flex gap-1" aria-label="Tipo de plantilla">
          {([["entreno", "Entreno", ""], ["nutricion", "Nutrición", "?tab=nutricion"]] as const).map(([k, label, search]) => (
            <Link key={k} href={`/coach/plantillas${search}`} replace scroll={false} onClick={() => setPanel(null)}
              aria-current={kind === k ? "page" : undefined} className={chip(kind === k)}>
              {label}{!loading && ` (${count(k)})`}
            </Link>
          ))}
        </nav>
        {mine.length > 0 && (
          <>
            <label className="relative block max-w-xl">
              <Search {...ICON} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nombre" aria-label="Buscar plantilla por nombre" className="field pl-12" />
            </label>
            {kind === "nutricion" && (
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por objetivo">
                {[{ value: "", label: "Todas" }, ...GOALS].map((g) => (
                  <button key={g.value} onClick={() => setGoal(g.value)} aria-pressed={goal === g.value} className={chip(goal === g.value)}>{g.label}</button>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {loading ? <p className="text-sm text-muted">Cargando…</p>
      : mine.length === 0 ? <EmptyState icon={LayoutTemplate}>{KINDS[kind].empty}</EmptyState>
      : shown.length === 0 ? <p className="text-sm text-muted">Ninguna plantilla coincide con la búsqueda.</p>
      : (
        <ul className="grid items-start gap-3 lg:grid-cols-2">
          {shown.map((t) => {
            const open = panel?.id === t.id ? panel : null;
            return (
              <li key={t.id} className="card min-w-0 space-y-3">
                <div>
                  <p className="flex items-start gap-2 font-medium">
                    <span className="min-w-0 break-words">{t.title}</span>
                    {isNew(t.created_at) && <span className="chip min-h-6 shrink-0 bg-accent/15 px-2.5 text-[10px] text-accent">Nuevo</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">{t.summary}</p>
                  <p className="mt-0.5 text-xs text-muted">Creada el {created(t.created_at)}</p>
                </div>

                <button onClick={() => openPanel(t, "load")} aria-expanded={open?.mode === "load"} className="btn-primary w-full">
                  <UserPlus size={18} strokeWidth={2} aria-hidden /> Cargar a una clienta
                </button>
                <div className="flex flex-wrap items-center gap-1">
                  <Link href={`${KINDS[t.kind].editor}/${t.id}?from=plantillas`} className="chip gap-1.5 bg-raised text-ink">
                    <SquarePen size={14} strokeWidth={1.75} aria-hidden /> Abrir
                  </Link>
                  <Link href={`${KINDS[t.kind].editor}/${t.id}/pdf?volver=lista`} aria-label={`Descargar PDF de ${t.title}`} className="chip gap-1.5 bg-raised text-ink">
                    <FileDown size={14} strokeWidth={1.75} aria-hidden /> PDF
                  </Link>
                  <button onClick={() => duplicate(t)} disabled={busy} className="chip gap-1.5 bg-raised text-ink disabled:opacity-60">
                    <Copy size={14} strokeWidth={1.75} aria-hidden /> Duplicar
                  </button>
                  <button onClick={() => openPanel(t, "rename")} aria-expanded={open?.mode === "rename"}
                    className={`chip gap-1.5 ${open?.mode === "rename" ? "chip-active" : "bg-raised text-ink"}`}>
                    <Pencil size={14} strokeWidth={1.75} aria-hidden /> Renombrar
                  </button>
                  <span className="flex-1" />
                  <DeleteButton armed={del.pending === t.id} onClick={() => remove(t)} disabled={busy} label={`Borrar la plantilla ${t.title}`} />
                </div>

                {open && (
                  <form className="space-y-2 border-t border-line pt-3"
                    onSubmit={(e) => { e.preventDefault(); void (open.mode === "rename" ? rename(t) : loadToClient(t)); }}>
                    {open.mode === "load" && (
                      <select value={open.clientId} onChange={(e) => setPanel({ ...open, clientId: e.target.value })} required
                        aria-label="Clienta" className="field bg-raised">
                        <option value="">{clients.length ? "Elige una clienta" : "No tienes clientas todavía"}</option>
                        {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
                      </select>
                    )}
                    <label className="block text-xs text-muted">
                      {open.mode === "load" ? "Nombre que verá la clienta" : "Nombre de la plantilla"}
                      <input value={open.title} onChange={(e) => setPanel({ ...open, title: e.target.value })} className="field mt-1 bg-raised text-ink" />
                    </label>
                    {open.mode === "load" && (
                      <p className="text-xs text-muted">Lo verá ya. Si tenía otro {KINDS[t.kind].thing} activo, queda inactivo, sin borrarse.</p>
                    )}
                    <div className="flex gap-2">
                      <button type="submit" disabled={busy} className="btn-primary flex-1">
                        {busy ? "Guardando…" : open.mode === "load" ? "Cargar y activar" : "Guardar nombre"}
                      </button>
                      <button type="button" onClick={() => setPanel(null)} className="chip bg-raised px-5 text-ink">Cancelar</button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}

function NumberField({ label, max, value, onChange }: { label: string; max: number; value: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-muted">
      {label}
      <input type="number" min={1} max={max} value={value} onChange={(e) => onChange(e.target.value)}
        className="field figure w-16 bg-raised px-2 text-center text-base" />
    </label>
  );
}
