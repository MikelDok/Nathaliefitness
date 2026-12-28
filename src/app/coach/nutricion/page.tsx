"use client";

// Planes de comida: plantillas (sin clienta, con objetivo) y planes de
// clientas (como mucho uno activo cada una). Duplicar copia el plan con sus
// comidas; borrar va con doble toque. Reglas en src/lib/mealPlans.ts (0021).

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Copy, FileUp, LayoutTemplate, Salad } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { useConfirm } from "@/lib/useConfirm";
import DeleteButton from "@/components/DeleteButton";
import MacroFields from "@/components/MacroFields";
import { EmptyState, PageHeader, chip } from "@/components/ui";
import { isNew } from "@/lib/dates";
import { parseNum } from "@/lib/numbers";
import { fmtNum } from "@/lib/progress";
import { DEMO_CLIENTS, demoMealPlans } from "@/lib/demo-data";
import {
  GOALS, KCAL_RANGES, PLAN_SELECT, activatePlan, copyPlan, deletePlan, filterPlans, goalLabel,
  type PlanSummary,
} from "@/lib/mealPlans";

type Client = { id: string; full_name: string };
const TEMPLATE = "template";

/** Chip pequeño de estado u objetivo (como los de Programas). */
const Badge = ({ children, tone = "plain" }: { children: React.ReactNode; tone?: "ok" | "new" | "plain" }) => (
  <span className={`chip min-h-6 shrink-0 px-2.5 text-[10px] ${{ ok: "bg-ok/15 text-ok", new: "bg-accent/15 text-accent", plain: "bg-surface text-ink" }[tone]}`}>
    {children}
  </span>
);

export default function NutricionCoach() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [me, setMe] = useState("");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const del = useConfirm();

  // crear
  const [title, setTitle] = useState("");
  const [dest, setDest] = useState(TEMPLATE);
  const [goal, setGoal] = useState("");
  const [macros, setMacros] = useState<[string, string, string, string]>(["", "", "", ""]);
  const [createMsg, setCreateMsg] = useState<string | null>(null);

  // filtros de plantillas
  const [fGoal, setFGoal] = useState("");
  const [fKcal, setFKcal] = useState("");

  // panel de duplicado: plan abierto, destino y título
  const [dup, setDup] = useState<{ id: string; target: string; title: string } | null>(null);

  async function load() {
    const sb = getSupabase();
    if (!sb) {
      // demo: una plantilla y el plan de la clienta de ejemplo, en memoria
      if (loading) { setPlans(demoMealPlans()); setClients(DEMO_CLIENTS); setDest(DEMO_CLIENTS[0].id); }
      setLoading(false);
      return;
    }
    const { data: u } = await sb.auth.getUser();
    if (!u.user) { setLoading(false); return; }
    setMe(u.user.id);
    const [{ data: pl, error }, { data: cl, error: clError }] = await Promise.all([
      sb.from("meal_plans").select(PLAN_SELECT).order("created_at", { ascending: false }),
      sb.from("profiles").select("id,full_name").eq("coach_id", u.user.id).eq("role", "client").order("full_name"),
    ]);
    if (error) { console.error("[Planes]", error); setMsg("No se pudieron cargar los planes (¿falta la migración 0021?)."); }
    else if (clError) { console.error("[Planes]", clError); setMsg("No se han podido cargar tus clientas. Recarga la página."); }
    setPlans((pl as PlanSummary[]) || []); setClients(cl || []);
    setLoading(false);
  }
  useEffect(() => { void load(); /* eslint-disable-next-line */ }, []);

  const clientName = (id: string | null) => clients.find((c) => c.id === id)?.full_name || "Clienta";
  const hasActive = (clientId: string, except?: string) =>
    plans.some((p) => p.client_id === clientId && p.is_active && p.id !== except);

  async function create() {
    setCreateMsg(null);
    if (!title.trim()) { setCreateMsg("Ponle un título al plan."); return; }
    const [k, p, f, c] = macros.map(parseNum);
    if ([k, p, f, c].some((n) => Number.isNaN(n))) { setCreateMsg("Revisa los objetivos: solo cifras, p. ej. 1900 o 19,5."); return; }
    const sb = getSupabase();
    if (!sb) { setCreateMsg("En la demo no se crean planes: abre el plan de ejemplo."); return; }
    if (!me) { setCreateMsg("Inicia sesión como entrenadora para crear."); return; }
    const { data, error } = await sb.from("meal_plans").insert({
      coach_id: me, client_id: dest === TEMPLATE ? null : dest, title: title.trim(), goal: goal || null,
      kcal_target: k, protein_g: p, fat_g: f, carbs_g: c,
    }).select("id").single();
    if (error || !data) { console.error("[Planes]", error); setCreateMsg("No se pudo crear el plan."); return; }
    // si la clienta no tenía plan activo, este se activa solo (trigger de la 0021)
    router.push(`/coach/nutricion/${data.id}`);
  }

  function openDup(p: PlanSummary) {
    if (dup?.id === p.id) { setDup(null); return; }
    setDup({ id: p.id, target: p.client_id ? TEMPLATE : (clients[0]?.id || TEMPLATE), title: `${p.title} (copia)` });
  }

  async function duplicate(p: PlanSummary) {
    if (!dup) return;
    setMsg(null);
    const clientId = dup.target === TEMPLATE ? null : dup.target;
    const newTitle = dup.title.trim() || `${p.title} (copia)`;
    const sb = getSupabase();
    let active = false;
    setBusy(true);
    if (!sb) {
      active = !!clientId && !hasActive(clientId);
      setPlans([{ ...p, id: `demo-${Date.now()}`, title: newTitle, client_id: clientId, is_active: active,
        created_at: new Date().toISOString() }, ...plans]);
    } else {
      const r = await copyPlan(sb, p.id, clientId, newTitle);
      if ("error" in r) { setBusy(false); setMsg(r.error); return; }
      active = r.active;
      await load();
    }
    setBusy(false); setDup(null);
    setMsg(!clientId
      ? `“${newTitle}” guardado como plantilla.`
      : active
        ? `“${newTitle}” copiado para ${clientName(clientId)} y activado (no tenía plan activo).`
        : `“${newTitle}” copiado para ${clientName(clientId)}, en preparación: pulsa Activar cuando quieras que lo vea.`);
  }

  async function activate(p: PlanSummary) {
    setMsg(null);
    const sb = getSupabase();
    if (!sb) {
      setPlans(plans.map((x) => (x.client_id === p.client_id ? { ...x, is_active: x.id === p.id } : x)));
    } else {
      setBusy(true);
      const ok = await activatePlan(sb, p.id);
      setBusy(false);
      if (!ok) { setMsg("No se pudo activar el plan."); return; }
      await load();
    }
    setMsg(`“${p.title}” es ahora el plan que ve ${clientName(p.client_id)}.`);
  }

  async function remove(p: PlanSummary) {
    if (!del.confirm(p.id)) return;
    setMsg(null);
    const sb = getSupabase();
    if (!sb) { setPlans(plans.filter((x) => x.id !== p.id)); return; }
    setBusy(true);
    const failed = await deletePlan(sb, p.id);
    setBusy(false);
    if (failed) { setMsg(failed); return; }
    setMsg(p.is_active
      ? `“${p.title}” borrado. ${clientName(p.client_id)} no tiene ahora plan activo: activa otro si lo tiene en preparación.`
      : `“${p.title}” borrado.`);
    void load();
  }

  const templates = plans.filter((p) => !p.client_id);
  const shownTemplates = filterPlans(templates, fGoal, fKcal);
  const assigned = plans.filter((p) => p.client_id)
    .sort((a, b) => clientName(a.client_id).localeCompare(clientName(b.client_id), "es")
      || Number(b.is_active) - Number(a.is_active) || b.created_at.localeCompare(a.created_at));

  // función, no componente: así el campo del título no pierde el foco al escribir
  function row(p: PlanSummary) {
    const open = dup?.id === p.id;
    const g = goalLabel(p.goal);
    return (
      <li key={p.id} className="py-3">
        <Link href={`/coach/nutricion/${p.id}`} className="flex items-center gap-3">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{p.title}</span>
            <span className="mt-0.5 block text-xs text-muted">
              {[p.client_id ? clientName(p.client_id) : "Plantilla",
                p.client_id && p.kcal_target != null ? `${fmtNum(Number(p.kcal_target))} kcal` : null,
                `${p.weeks} sem`].filter(Boolean).join(" · ")}
            </span>
          </span>
          <ChevronRight size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {isNew(p.created_at) && <Badge tone="new">Nuevo</Badge>}
          {p.client_id && (p.is_active ? <Badge tone="ok">Activo</Badge> : <Badge>En preparación</Badge>)}
          {g && <Badge>{g}</Badge>}
          {!p.client_id && p.kcal_target != null && <Badge>{fmtNum(Number(p.kcal_target))} kcal</Badge>}
          <span className="flex-1" />
          {p.client_id && !p.is_active && (
            <button onClick={() => activate(p)} disabled={busy}
              title={`Hacer que ${clientName(p.client_id)} vea este plan`}
              className="chip shrink-0 bg-ok/15 text-ok disabled:opacity-60">
              Activar
            </button>
          )}
          <button onClick={() => openDup(p)} aria-expanded={open}
            className={`chip shrink-0 gap-1.5 ${open ? "chip-active" : "bg-surface text-ink"}`}>
            <Copy size={14} strokeWidth={1.75} aria-hidden /> Duplicar
          </button>
          <DeleteButton armed={del.pending === p.id} onClick={() => remove(p)} disabled={busy} label={`Borrar el plan ${p.title}`} />
        </div>
        {open && dup && (
          <div className="card mt-2 space-y-2 p-3">
            <select value={dup.target} onChange={(e) => setDup({ ...dup, target: e.target.value })}
              aria-label="Destino de la copia" className="field bg-raised py-2.5">
              <option value={TEMPLATE}>Como plantilla</option>
              {clients.map((c) => <option key={c.id} value={c.id}>Para {c.full_name}</option>)}
            </select>
            <input value={dup.title} onChange={(e) => setDup({ ...dup, title: e.target.value })}
              aria-label="Título de la copia" className="field bg-raised py-2.5" />
            {dup.target !== TEMPLATE && (
              <p className="text-[11px] text-muted">
                {hasActive(dup.target)
                  ? `${clientName(dup.target)} ya tiene un plan activo: la copia quedará en preparación.`
                  : `${clientName(dup.target)} no tiene plan activo: la copia se activará sola.`}
              </p>
            )}
            <button onClick={() => duplicate(p)} disabled={busy} className="btn-primary w-full">
              {busy ? "Copiando…" : "Copiar plan"}
            </button>
          </div>
        )}
      </li>
    );
  }

  return (
    <main className="space-y-8">
      <PageHeader eyebrow="Nutrición" title="Planes de comida"
        right={
          <Link href="/coach/importar" className="chip mt-1 shrink-0 gap-1.5 bg-surface text-ink">
            <FileUp size={16} strokeWidth={1.75} aria-hidden /> Subir documento
          </Link>
        } />

      {msg && <p role="status" className="rounded-xl bg-accent/15 p-3 text-xs">{msg}</p>}

      <div className="grid gap-8 lg:grid-cols-[2fr_3fr]">
        <section className="card space-y-3 self-start">
          <p className="eyebrow">Crear plan</p>
          <input value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder="Título (p. ej. Definición · 1.500 kcal)" aria-label="Título del plan"
            className="field bg-raised" />
          <select value={dest} onChange={(e) => setDest(e.target.value)} aria-label="Para quién"
            className="field truncate bg-raised">
            <option value={TEMPLATE}>Plantilla (sin clienta)</option>
            {clients.map((c) => <option key={c.id} value={c.id}>Para {c.full_name}</option>)}
          </select>
          <select value={goal} onChange={(e) => setGoal(e.target.value)} aria-label="Objetivo"
            className="field bg-raised">
            <option value="">Objetivo (opcional)</option>
            {GOALS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
          <MacroFields what="del plan (al día)" values={macros}
            onChange={(i, v) => setMacros((m) => m.map((x, k) => (k === i ? v : x)) as [string, string, string, string])} />
          {dest !== TEMPLATE && hasActive(dest) && (
            <p className="text-[11px] text-muted">
              {clientName(dest)} ya tiene un plan activo: este quedará en preparación hasta que pulses Activar.
            </p>
          )}
          {createMsg && <p className="text-xs text-danger">{createMsg}</p>}
          <button onClick={create} className="btn-primary w-full">Crear y abrir editor</button>
          <p className="text-[11px] text-muted">
            Pautas de fitness y bienestar; la nutrición clínica queda fuera de la app.
          </p>
        </section>

        <div className="min-w-0 space-y-8">
          <section>
            <p className="eyebrow flex items-center gap-1.5 border-b border-line pb-2">
              <LayoutTemplate size={14} strokeWidth={2} aria-hidden /> Plantillas ({templates.length})
                </p>
            <Link href="/coach/plantillas?tab=nutricion" className="mt-2 inline-block text-xs font-medium text-accent underline underline-offset-2">Ver todas en Plantillas</Link>
            {templates.length > 0 && (
              <div className="mt-3 space-y-2">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por objetivo">
                  {[{ value: "", label: "Todas" }, ...GOALS].map((g) => (
                    <button key={g.value} onClick={() => setFGoal(g.value)} aria-pressed={fGoal === g.value}
                      className={chip(fGoal === g.value)}>{g.label}</button>
                  ))}
                </div>
                <select value={fKcal} onChange={(e) => setFKcal(e.target.value)} aria-label="Filtrar por kcal"
                  className="field w-auto bg-surface py-2 text-xs">
                  <option value="">Cualquier kcal</option>
                  {KCAL_RANGES.map((r) => <option key={r.key} value={r.key}>{r.label} kcal</option>)}
                </select>
              </div>
            )}
            {loading ? <p className="py-3 text-sm text-muted">Cargando…</p>
            : templates.length === 0 ? (
              <p className="py-3 text-sm text-muted">
                Sin plantillas aún. Crea una eligiendo “Plantilla (sin clienta)”, o pulsa “Duplicar” en un plan y elige “Como plantilla”.
              </p>
            ) : shownTemplates.length === 0 ? (
              <p className="py-3 text-sm text-muted">Ninguna plantilla con esos filtros.</p>
            ) : (
              <ul className="divide-y divide-line">{shownTemplates.map(row)}</ul>
            )}
          </section>

          <section>
            <p className="eyebrow border-b border-line pb-2">Planes de clientas ({assigned.length})</p>
            {loading ? <p className="py-3 text-sm text-muted">Cargando…</p>
            : assigned.length === 0 ? (
              <EmptyState icon={Salad}>Todavía no hay planes de clientas.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">{assigned.map(row)}</ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
