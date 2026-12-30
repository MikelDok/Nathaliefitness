"use client";

// Bloque "Necesidades nutricionales" de la ficha (0035): datos de la clienta,
// cálculo automático (con sus ajustes), planificación asignada e historial.
// El cálculo lo hace la base al guardar; aquí se vuelve a leer.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Calculator, ChevronDown } from "lucide-react";
import MacroFields from "@/components/MacroFields";
import { getSupabase } from "@/lib/supabase";
import { parseNum } from "@/lib/numbers";
import { fmtNum } from "@/lib/progress";
import {
  INTENSITIES, JOBS, LEVELS, NEED_GOALS, NO_PARAMS, SEXES, calcChanged, calcWarnings, goalRange, kcalOf, optLabel, parseSigned,
  rangeOf, type Calc, type Config, type Intake, type NeedGoal, type Params, type Target,
} from "@/lib/needs";

type Data = { intake: Intake | null; config: Config | null; params: Params; calcs: Calc[]; target: Target | null };
const HISTORY = 30;
const tens = (n: number) => fmtNum(Math.round(n / 10) * 10);
const day = (iso: string) => new Date(iso).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
const text = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmtNum(Math.abs(n))} %`;

function Figures({ kcal, p, g, c }: { kcal: number; p: number; g: number; c: number }) {
  const cells: [string, string][] = [["kcal", fmtNum(kcal)], ["Prot", `${fmtNum(p)} g`], ["Grasa", `${fmtNum(g)} g`], ["Hidratos", `${fmtNum(c)} g`]];
  return (
    <dl className="grid grid-cols-4 gap-2">
      {cells.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-muted">{k}</dt>
          <dd className="figure mt-0.5 text-xl">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function ClientNeeds({ clientId }: { clientId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [adjust, setAdjust] = useState<{ level: string; goal: string; pct: string; protein: string; fat: string } | null>(null);
  const [manual, setManual] = useState<[string, string, string, string] | null>(null);
  const [history, setHistory] = useState(false);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) return;
    const [i, cfg, p, c, t] = await Promise.all([
      sb.from("nutrition_intake").select("*").eq("client_id", clientId).maybeSingle(),
      sb.from("nutrition_config").select("*").maybeSingle(), // la RLS solo deja la suya
      sb.from("nutrition_params").select("*").eq("client_id", clientId).maybeSingle(),
      sb.from("nutrition_calcs").select("*").eq("client_id", clientId).order("created_at", { ascending: false }).limit(HISTORY),
      sb.from("nutrition_targets").select("*").eq("client_id", clientId).maybeSingle(),
    ]);
    const error = i.error ?? cfg.error ?? p.error ?? c.error ?? t.error;
    if (error) { console.error("[Necesidades]", error); setFailed(true); return; }
    setFailed(false);
    setD({ intake: i.data, config: cfg.data, params: p.data ?? NO_PARAMS, calcs: (c.data as Calc[]) ?? [], target: t.data });
  }, [clientId]);
  useEffect(() => { void load(); }, [load]);

  /** Guarda, vuelve a leer (el cálculo puede haber cambiado) y avisa. */
  async function run(write: () => PromiseLike<{ error: unknown }>, ok: string): Promise<boolean> {
    setBusy(true); setMsg(null);
    const { error } = await write();
    if (error) console.error("[Necesidades]", error);
    else await load();
    setBusy(false);
    setMsg(error ? { ok: false, text: "No se pudo guardar. Inténtalo de nuevo." } : { ok: true, text: ok });
    return !error;
  }

  const calc = d?.calcs[0] ?? null;
  const sb = getSupabase();

  // ---------- Ajustes del cálculo ----------
  function openAdjust() {
    const p = d!.params;
    const goal = p.goal ?? d!.intake!.goal;
    setMsg(null);
    setAdjust({
      level: String(p.activity_level ?? ""), goal: p.goal ?? "",
      pct: p.pct_goal === goal ? text(p.goal_pct) : "", protein: text(p.protein_gkg), fat: text(p.fat_gkg),
    });
  }
  async function saveAdjust() {
    if (!adjust || !d?.config || !d.intake || !sb) return;
    const goal = (adjust.goal || d.intake.goal) as NeedGoal;
    const read = (raw: string, r: { min: number; max: number }, name: string, dec: number) => {
      const n = parseSigned(raw, dec);
      if (n != null && !(n >= r.min && n <= r.max)) throw new Error(`${name}: entre ${text(r.min)} y ${text(r.max)}.`);
      return n;
    };
    let row: Params;
    try {
      const pct = read(adjust.pct, goalRange(d.config, goal), "% del objetivo", 1);
      row = {
        activity_level: adjust.level ? Number(adjust.level) : null, goal: (adjust.goal || null) as NeedGoal | null,
        goal_pct: pct, pct_goal: pct == null ? null : goal,
        protein_gkg: read(adjust.protein, rangeOf(d.config, "protein"), "Proteína", 2),
        fat_gkg: read(adjust.fat, rangeOf(d.config, "fat"), "Grasa", 2),
      };
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); return; }
    if (await run(() => sb.from("nutrition_params").upsert({ client_id: clientId, ...row, updated_at: new Date().toISOString() }, { onConflict: "client_id" }),
      "Cálculo actualizado.")) setAdjust(null);
  }

  // ---------- Planificación ----------
  const assign = (t: Pick<Target, "kcal" | "protein_g" | "fat_g" | "carbs_g" | "source">, ok: string) => run(() =>
    sb!.from("nutrition_targets").upsert({
      client_id: clientId, kcal: t.kcal, protein_g: t.protein_g, fat_g: t.fat_g, carbs_g: t.carbs_g, source: t.source,
      calc_id: calc?.id ?? null, updated_at: new Date().toISOString(),
    }, { onConflict: "client_id" }), ok);

  async function saveManual() {
    const n = manual!.map((x) => parseNum(x));
    if (n.some((x) => x == null || Number.isNaN(x)) || !n[0]) { setMsg({ ok: false, text: "Escribe las kcal y los tres macros en cifras." }); return; }
    const [kcal, protein_g, fat_g, carbs_g] = n as number[];
    if (await assign({ kcal, protein_g, fat_g, carbs_g, source: "manual" }, "Planificación guardada.")) setManual(null);
  }

  // ---------- Pantalla ----------
  const title = (
    <div className="flex min-h-9 items-center gap-3 border-b border-line pb-2">
      <p className="eyebrow flex flex-1 items-center gap-1.5">
        <Calculator size={14} strokeWidth={2} aria-hidden /> Necesidades nutricionales
      </p>
      {calc && <span className="chip min-h-6 bg-surface px-2.5 text-[10px] text-ink">Estimación inicial</span>}
    </div>
  );
  if (failed) return <section className="space-y-3">{title}<p className="text-xs text-danger">No se pudo leer la calculadora (¿falta la migración 0035?).</p></section>;
  if (!d) return <section className="space-y-3">{title}<p className="text-sm text-muted">Cargando…</p></section>;

  const { intake, config, params, target } = d;
  const adjusted = [params.activity_level, params.goal, params.goal_pct, params.protein_gkg, params.fat_gkg].some((v) => v != null);
  const goalNow = (adjust?.goal || intake?.goal) as NeedGoal | undefined;
  const typed = manual?.map((x) => parseNum(x) ?? NaN);
  const inputs: [string, string][] = calc && intake ? [
    ["Datos", `${optLabel(SEXES, calc.sex)} · ${calc.age} años`],
    ["Altura y peso", `${fmtNum(calc.height_cm)} cm · ${fmtNum(calc.weight_kg)} kg`],
    ["Trabajo y pasos", `${optLabel(JOBS, intake.job)} · ${fmtNum(intake.steps)} pasos`],
    ["Entreno", intake.training_days ? `${intake.training_days} días · ${intake.session_min} min · ${optLabel(INTENSITIES, intake.intensity).toLowerCase()}` : "No entrena"],
    ["Actividad", `${LEVELS[calc.activity_level - 1]} × ${text(calc.factor)}${calc.activity_level !== calc.steps_level ? ` (por pasos: ${LEVELS[calc.steps_level - 1]})` : ""}`],
    ["Objetivo", `${optLabel(NEED_GOALS, calc.goal)} · ${signed(calc.goal_pct)}`],
  ] : [];

  return (
    <section className="space-y-5">
      {title}
      {!intake ? (
        <p className="text-sm text-muted">Aún no ha rellenado su cuestionario inicial. Se lo recordamos en su Inicio.</p>
      ) : !calc ? (
        <p className="text-sm text-muted">Faltan datos para calcular: su peso o su fecha de nacimiento.</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            {inputs.map(([k, v]) => (
              <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="mt-0.5">{v}</dd></div>
            ))}
          </dl>
          {calcWarnings(calc, config?.carbs_low ?? 0).map((w) => (
            <p key={w} className="flex items-start gap-2 text-xs text-danger">
              <AlertTriangle size={14} strokeWidth={2} aria-hidden className="mt-px shrink-0" /> {w}
            </p>
          ))}

          {/* ---------- Cálculo automático ---------- */}
          <div className="card space-y-3">
            <div className="flex items-center gap-2">
              <h3 className="eyebrow flex-1">Cálculo automático</h3>
              {adjusted && <span className="text-xs text-muted">Con tus ajustes</span>}
              {!adjust && config && <button onClick={openAdjust} className="chip bg-raised text-ink">Ajustar</button>}
            </div>
            <p className="text-sm text-muted">TMB {tens(calc.bmr)} kcal · GET {tens(calc.tdee)} kcal</p>
            <Figures kcal={calc.kcal} p={calc.protein_g} g={calc.fat_g} c={calc.carbs_g} />
            <p className="text-xs text-muted">Proteína {text(calc.protein_gkg)} g/kg · Grasa {text(calc.fat_gkg)} g/kg</p>

            {adjust && config && goalNow && (
              <div className="space-y-3 border-t border-line pt-3">
                <label className="block text-xs text-muted">Nivel de actividad
                  <select value={adjust.level} onChange={(e) => setAdjust({ ...adjust, level: e.target.value })} className="field mt-1 bg-raised">
                    <option value="">Según sus pasos ({LEVELS[calc.steps_level - 1]})</option>
                    {LEVELS.map((l, i) => <option key={l} value={i + 1}>{l} × {text(config[`factor_${i + 1}`])}</option>)}
                  </select>
                </label>
                <label className="block text-xs text-muted">Objetivo
                  {/* cada objetivo tiene su rango: al cambiarlo, el % vuelve al de por defecto */}
                  <select value={adjust.goal} onChange={(e) => setAdjust({ ...adjust, goal: e.target.value, pct: "" })} className="field mt-1 bg-raised">
                    <option value="">El que eligió ella ({optLabel(NEED_GOALS, intake.goal)})</option>
                    {NEED_GOALS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([["pct", "% objetivo", goalRange(config, goalNow)], ["protein", "Prot g/kg", rangeOf(config, "protein")],
                    ["fat", "Grasa g/kg", rangeOf(config, "fat")]] as const).map(([k, label, r]) => (
                    <label key={k} className="min-w-0 text-xs text-muted">{label}
                      {/* sin inputMode decimal en el %: el teclado del iPhone no trae el signo menos */}
                      <input value={adjust[k]} onChange={(e) => setAdjust({ ...adjust, [k]: e.target.value })} placeholder={text(r.def)}
                        type="text" inputMode={k === "pct" ? "text" : "decimal"} className="field figure mt-1 bg-raised px-2 text-center text-base" />
                      <span className="mt-1 block text-center text-[11px]">{text(r.min)} a {text(r.max)}</span>
                    </label>
                  ))}
                </div>
                <p className="text-[11px] text-muted">Vacío: el valor por defecto de <Link href="/coach/ajustes" className="text-accent underline">Ajustes</Link>.</p>
                <div className="flex flex-wrap gap-2">
                  <button onClick={saveAdjust} disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Recalcular"}</button>
                  <button onClick={() => { setAdjust(null); setMsg(null); }} disabled={busy} className="chip min-h-11 bg-raised text-ink">Cancelar</button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* ---------- Planificación asignada: también a mano, sin cálculo ---------- */}
      <div className="card space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="eyebrow flex-1">Planificación asignada</h3>
          {target && <span className="text-xs text-muted">{target.source === "calculo" ? "Del cálculo" : "A mano"} · {day(target.updated_at)}</span>}
        </div>
        {target
          ? <Figures kcal={target.kcal} p={target.protein_g} g={target.fat_g} c={target.carbs_g} />
          : <p className="text-sm text-muted">Sin asignar. Lo que decidas aquí será el objetivo en el editor de su plan de comidas.</p>}

        {calcChanged(target, d.calcs) && calc && target && (
          <div role="status" className="space-y-2 rounded-xl bg-accent/15 p-3 text-sm">
            <p><strong>El cálculo ha cambiado.</strong> Ahora sale {fmtNum(calc.kcal)} kcal · P {fmtNum(calc.protein_g)} · G {fmtNum(calc.fat_g)} · C {fmtNum(calc.carbs_g)}. La planificación sigue igual.</p>
            <button onClick={() => void assign(target, "Revisado: la planificación se queda como estaba.")} disabled={busy} className="chip bg-raised text-ink">
              Mantener la planificación
            </button>
          </div>
        )}

        {manual ? (
          <div className="space-y-3">
            <MacroFields what="de la planificación" values={manual}
              onChange={(i, v) => setManual((m) => m!.map((x, j) => (j === i ? v : x)) as [string, string, string, string])} />
            {typed && typed.every((n) => !Number.isNaN(n)) && Math.abs(kcalOf(typed[1], typed[2], typed[3]) - typed[0]) > 25 && (
              <p className="text-xs text-muted">Esos macros suman {fmtNum(kcalOf(typed[1], typed[2], typed[3]))} kcal.</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button onClick={saveManual} disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Guardar"}</button>
              <button onClick={() => { setManual(null); setMsg(null); }} disabled={busy} className="chip min-h-11 bg-raised text-ink">Cancelar</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {calc && (
              <button onClick={() => void assign({ ...calc, source: "calculo" }, "Planificación asignada.")}
                disabled={busy || calc.carbs_g < 0 || (target?.source === "calculo" && !calcChanged(target, d.calcs))} className="btn-primary">
                Usar el cálculo
              </button>
            )}
            <button onClick={() => { setMsg(null); const b = target ?? calc; setManual(b ? [text(b.kcal), text(b.protein_g), text(b.fat_g), text(b.carbs_g)] : ["", "", "", ""]); }}
              disabled={busy} className="chip min-h-11 bg-raised text-ink">Escribir a mano</button>
          </div>
        )}
      </div>
      {msg && <p role="status" className={`text-xs ${msg.ok ? "text-ok" : "text-danger"}`}>{msg.text}</p>}

      {/* ---------- Historial ---------- */}
      {d.calcs.length > 0 && (
        <div>
          <button onClick={() => setHistory((h) => !h)} aria-expanded={history} className="flex min-h-11 w-full items-center gap-2 text-left text-sm">
            <span className="flex-1">Historial de cálculos ({d.calcs.length === HISTORY ? `últimos ${HISTORY}` : d.calcs.length})</span>
            <ChevronDown size={20} strokeWidth={1.75} aria-hidden className={`text-muted transition-transform motion-reduce:transition-none ${history ? "rotate-180" : ""}`} />
          </button>
          {history && (
            <ul className="divide-y divide-line border-t border-line">
              {d.calcs.map((c) => (
                <li key={c.id} className="py-3 text-sm">
                  <p className="flex justify-between gap-3">
                    <span>{fmtNum(c.kcal)} kcal · P {fmtNum(c.protein_g)} · G {fmtNum(c.fat_g)} · C {fmtNum(c.carbs_g)}</span>
                    <span className="shrink-0 text-xs text-muted">{day(c.created_at)}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {fmtNum(c.weight_kg)} kg · {LEVELS[c.activity_level - 1]} × {text(c.factor)} · {optLabel(NEED_GOALS, c.goal)} {signed(c.goal_pct)} · TMB {tens(c.bmr)} · GET {tens(c.tdee)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
