"use client";

// Bloque "Nutrición" de la ficha de la clienta: su plan activo, los que
// están en preparación (con Activar) y "Asignar plan" desde una plantilla
// (se copia y se abre el editor para retocarla). Reglas en lib/mealPlans.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, LayoutTemplate, Plus } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { chip } from "@/components/ui";
import { fmtNum } from "@/lib/progress";
import { demoMealPlans } from "@/lib/demo-data";
import {
  GOALS, PLAN_SELECT, activatePlan, copyPlan, filterPlans, goalLabel, type PlanSummary,
} from "@/lib/mealPlans";

const meta = (p: PlanSummary) =>
  [goalLabel(p.goal), p.kcal_target != null ? `${fmtNum(Number(p.kcal_target))} kcal` : null, `${p.weeks} sem`]
    .filter(Boolean).join(" · ");

export default function ClientNutrition({ clientId, clientName }: { clientId: string; clientName: string }) {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [templates, setTemplates] = useState<PlanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // asignar: panel abierto, filtro, plantilla elegida y título
  const [assign, setAssign] = useState(false);
  const [fGoal, setFGoal] = useState("");
  const [pick, setPick] = useState<{ id: string; title: string } | null>(null);

  async function load() {
    const sb = getSupabase();
    if (!sb) {
      const all = demoMealPlans();
      setPlans(all.filter((p) => p.client_id)); setTemplates(all.filter((p) => !p.client_id));
      setLoading(false);
      return;
    }
    const [{ data: own, error }, { data: tpl }] = await Promise.all([
      sb.from("meal_plans").select(PLAN_SELECT).eq("client_id", clientId).order("created_at", { ascending: false }),
      sb.from("meal_plans").select(PLAN_SELECT).is("client_id", null).order("title"),
    ]);
    if (error) { console.error("[Planes]", error); setMsg("No se pudieron cargar sus planes (¿falta la migración 0021?)."); }
    setPlans((own as PlanSummary[]) || []); setTemplates((tpl as PlanSummary[]) || []);
    setLoading(false);
  }
  useEffect(() => { void load(); /* eslint-disable-next-line */ }, [clientId]);

  const active = plans.find((p) => p.is_active) ?? null;
  const preparing = plans.filter((p) => !p.is_active);

  async function activate(p: PlanSummary) {
    setMsg(null);
    const sb = getSupabase();
    if (!sb) { setPlans(plans.map((x) => ({ ...x, is_active: x.id === p.id }))); return; }
    setBusy(true);
    const ok = await activatePlan(sb, p.id);
    setBusy(false);
    if (!ok) { setMsg("No se pudo activar el plan."); return; }
    setMsg(`Ahora ${clientName} ve “${p.title}”.`);
    void load();
  }

  async function doAssign() {
    if (!pick) return;
    setMsg(null);
    const sb = getSupabase();
    if (!sb) { setMsg("En la demo no se asignan planes: se copiaría y se abriría el editor."); return; }
    setBusy(true);
    const r = await copyPlan(sb, pick.id, clientId, pick.title);
    setBusy(false);
    if ("error" in r) { setMsg(r.error); return; }
    // el editor muestra si ha quedado activo o en preparación
    router.push(`/coach/nutricion/${r.id}`);
  }

  const shown = filterPlans(templates, fGoal, "");

  return (
    <section className="space-y-3">
      <p className="eyebrow border-b border-line pb-2">Nutrición</p>
      {msg && <p role="status" className="text-xs text-accent">{msg}</p>}

      {loading ? (
        <p className="text-sm text-muted">Cargando…</p>
      ) : (
        <>
          {active ? (
            <Link href={`/coach/nutricion/${active.id}`} className="card flex items-center gap-3">
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{active.title}</span>
                  <span className="chip min-h-6 shrink-0 bg-ok/15 px-2.5 text-[10px] text-ok">Activo</span>
                </span>
                <span className="mt-0.5 block text-xs text-muted">{meta(active)}</span>
              </span>
              <ChevronRight size={18} strokeWidth={1.75} aria-hidden className="shrink-0 text-muted" />
            </Link>
          ) : (
            <p className="text-sm text-muted">Sin plan activo: ahora no ve ningún plan de comidas.</p>
          )}

          {preparing.length > 0 && (
            <div>
              <p className="text-xs text-muted">En preparación (aún no los ve)</p>
              <ul className="divide-y divide-line">
                {preparing.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 py-2">
                    <Link href={`/coach/nutricion/${p.id}`} className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{p.title}</span>
                      <span className="block text-xs text-muted">{meta(p)}</span>
                    </Link>
                    <button onClick={() => activate(p)} disabled={busy}
                      title={`Hacer que ${clientName} vea este plan`}
                      className="chip shrink-0 bg-ok/15 text-ok disabled:opacity-60">
                      Activar
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <button onClick={() => { setAssign(!assign); setPick(null); }} aria-expanded={assign}
            className={`chip gap-1.5 ${assign ? "chip-active" : "bg-surface text-ink"}`}>
            <Plus size={14} strokeWidth={1.75} aria-hidden /> Asignar plan
          </button>

          {assign && (
            <div className="card space-y-3">
              <p className="eyebrow flex items-center gap-1.5">
                <LayoutTemplate size={14} strokeWidth={2} aria-hidden /> Elige una plantilla
              </p>
              {templates.length === 0 ? (
                <p className="text-xs text-muted">
                  Aún no hay plantillas. Créalas en <Link href="/coach/nutricion" className="text-accent underline">Nutrición</Link>.
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por objetivo">
                    {[{ value: "", label: "Todas" }, ...GOALS].map((g) => (
                      <button key={g.value} onClick={() => { setFGoal(g.value); setPick(null); }} aria-pressed={fGoal === g.value}
                        className={`${chip(fGoal === g.value)} ${fGoal === g.value ? "" : "bg-raised"}`}>{g.label}</button>
                    ))}
                  </div>
                  {shown.length === 0 ? (
                    <p className="text-xs text-muted">Ninguna plantilla con ese objetivo.</p>
                  ) : (
                    <ul className="divide-y divide-line" role="radiogroup" aria-label="Plantillas">
                      {shown.map((t) => (
                        <li key={t.id}>
                          <button onClick={() => setPick({ id: t.id, title: t.title })} role="radio" aria-checked={pick?.id === t.id}
                            className="flex w-full items-center gap-3 py-2 text-left">
                            <span aria-hidden className={`h-4 w-4 shrink-0 rounded-full border-2 ${pick?.id === t.id ? "border-accent bg-accent" : "border-muted/60"}`} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm">{t.title}</span>
                              <span className="block text-xs text-muted">{meta(t)}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {pick && (
                    <div className="space-y-2">
                      <input value={pick.title} onChange={(e) => setPick({ ...pick, title: e.target.value })}
                        aria-label="Título del plan para la clienta" className="field bg-raised py-2.5" />
                      <p className="text-[11px] text-muted">
                        Se copia a {clientName} (cambiar la plantilla después no le afecta) y se abre el editor para retocarlo.
                        {active ? " Como ya tiene un plan activo, quedará en preparación hasta que pulses Activar." : " Como no tiene plan activo, se activará solo."}
                      </p>
                      <button onClick={doAssign} disabled={busy} className="btn-primary w-full">
                        {busy ? "Copiando…" : "Asignar y abrir editor"}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
