"use client";

// Cuestionario inicial de la clienta (0035). Sale tras la bienvenida la
// primera vez (hasta entonces no se marca onboarded_at) y se edita desde
// Perfil. Se guarda todo junto con la RPC save_intake.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { ICON, chip } from "@/components/ui";
import { loginPath } from "@/lib/auth";
import { fmtBirth } from "@/lib/birthday";
import { requireAuth } from "@/lib/config";
import { localDay } from "@/lib/dates";
import { parseNum } from "@/lib/numbers";
import { fmtNum } from "@/lib/progress";
import { getSupabase } from "@/lib/supabase";
import { DEMO_WELCOME_KEY, WATER_OPTIONS } from "@/lib/welcome";
import {
  EMPTY_DRAFT, INTENSITIES, JOBS, NEED_GOALS, PREFS, PREF_MAX, SEXES, intakeErrors, intakePayload, type Intake, type IntakeDraft,
} from "@/lib/needs";

const TITLES = ["Sobre ti", "Tu día a día", "Tu entreno", "Tu objetivo", "Tus preferencias"];
const GOAL_MAX = 200;
const text = (n: number) => String(n).replace(".", ",");

/** Opciones de una sola elección, con explicación opcional. */
function Choice<T extends string>({ label, options, value, onChange }: {
  label: string; options: { value: T; label: string; hint?: string }[]; value: T | ""; onChange: (v: T) => void;
}) {
  const hints = options.some((o) => o.hint);
  return (
    <div>
      <p className="eyebrow">{label}</p>
      <div role="radiogroup" aria-label={label} className={`mt-2 ${hints ? "space-y-2" : "flex flex-wrap gap-1.5"}`}>
        {options.map((o) => {
          const on = value === o.value;
          return hints ? (
            <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
              className={`block min-h-11 w-full rounded-xl px-4 py-3 text-left text-sm ${on ? "bg-ink text-bg" : "bg-surface"}`}>
              <span className="font-medium">{o.label}</span>
              {o.hint && <span className={`mt-0.5 block text-xs ${on ? "" : "text-muted"}`}>{o.hint}</span>}
            </button>
          ) : (
            <button key={o.value} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.value)}
              className={`${chip(on)} min-h-11 px-4 ${on ? "" : "bg-surface"}`}>{o.label}</button>
          );
        })}
      </div>
    </div>
  );
}

function Field({ label, unit, help, ...input }: { label: string; unit?: string; help?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="eyebrow">{label}</span>
      <span className="mt-2 flex items-center gap-3">
        <input className="field min-w-0 flex-1 text-base" {...input} />
        {unit && <span className="w-14 shrink-0 text-sm text-muted">{unit}</span>}
      </span>
      {help && <span className="mt-1.5 block text-xs text-muted">{help}</span>}
    </label>
  );
}

export default function Cuestionario() {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [uid, setUid] = useState<string | null>(null);
  const [first, setFirst] = useState(true);       // primer acceso: falta onboarded_at
  const [saved, setSaved] = useState(false);      // ya lo tenía relleno
  const [lastWeight, setLastWeight] = useState<{ kg: number; day: string } | null>(null);
  const [d, setD] = useState<IntakeDraft>(EMPTY_DRAFT);
  const [prefs, setPrefs] = useState<Record<string, string>>({});
  const [words, setWords] = useState("");         // profiles.goals, con sus palabras
  const [water, setWater] = useState<number | null>(null);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const set = (p: Partial<IntakeDraft>) => { setD((x) => ({ ...x, ...p })); setErrors([]); };

  useEffect(() => {
    const sb = getSupabase();
    if (!requireAuth || !sb) { setState("ready"); return; }
    (async () => {
      const { data: s } = await sb.auth.getSession();
      const id = s.session?.user.id;
      if (!id) { router.replace(loginPath()); return; }
      setUid(id);
      const [p, i, w] = await Promise.all([
        sb.from("profiles").select("role,birth_date,goals,water_goal_ml,onboarded_at").eq("id", id).maybeSingle(),
        sb.from("nutrition_intake").select("*").eq("client_id", id).maybeSingle(),
        sb.from("measurements").select("weight_kg,measured_at").eq("client_id", id)
          .gt("weight_kg", 0).order("measured_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      if (p.data?.role === "coach") { router.replace("/coach"); return; }
      const error = p.error ?? i.error ?? w.error;
      if (error || !p.data) { console.error("[Cuestionario]", error); setState("failed"); return; }
      const x = i.data as Intake | null;
      setFirst(!p.data.onboarded_at);
      setSaved(!!x);
      setWords(p.data.goals ?? "");
      setWater(p.data.water_goal_ml ?? 2000);
      if (w.data) setLastWeight({ kg: Number(w.data.weight_kg), day: w.data.measured_at });
      setD({
        ...EMPTY_DRAFT, birth: p.data.birth_date ?? "",
        ...(x && {
          sex: x.sex, height: text(x.height_cm), job: x.job, steps: String(x.steps), days: String(x.training_days),
          minutes: x.training_days ? String(x.session_min) : "", intensity: x.training_days ? x.intensity : "" as const, goal: x.goal,
        }),
      });
      if (x) setPrefs(Object.fromEntries(PREFS.map((f) => [f.key, x[f.key]])));
      setState("ready");
    })();
  }, [router]);

  useEffect(() => {
    if (state !== "ready") return;
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [step, state]);

  function leave() {
    if (!requireAuth) try { sessionStorage.setItem(DEMO_WELCOME_KEY, "1"); } catch { /* nada */ }
    router.replace(saved ? "/perfil" : "/");
  }

  /** "Lo completo luego" (o si no se puede leer): entra en la app; Inicio se lo recuerda. */
  async function later() {
    const sb = getSupabase();
    if (requireAuth && sb && uid) {
      setBusy(true);
      const { error } = await sb.from("profiles").update({ onboarded_at: new Date().toISOString() }).eq("id", uid).is("onboarded_at", null);
      setBusy(false);
      if (error) { console.error("[Cuestionario]", error); setErrors(["No hay conexión. Inténtalo de nuevo."]); return; }
    }
    leave();
  }

  async function next() {
    const e = intakeErrors(d, step, localDay(), !lastWeight);
    setErrors(e);
    if (e.length) return;
    if (step < TITLES.length - 1) { setStep(step + 1); return; }
    const sb = getSupabase();
    if (requireAuth && sb && uid) {
      setBusy(true);
      let { error } = await sb.rpc("save_intake", {
        p: intakePayload(d, prefs), p_birth: d.birth, p_weight: lastWeight ? null : parseNum(d.weight), p_day: localDay(),
      });
      if (!error && (first || !saved)) {
        ({ error } = await sb.from("profiles").update({
          goals: words.trim().slice(0, GOAL_MAX) || null, ...(water && { water_goal_ml: water }),
          ...(first && { onboarded_at: new Date().toISOString() }),
        }).eq("id", uid));
      }
      setBusy(false);
      if (error) { console.error("[Cuestionario]", error); setErrors(["No se pudo guardar. Inténtalo de nuevo."]); return; }
    }
    leave();
  }

  if (state === "loading") return null;
  if (state === "failed") {
    return (
      <main className="mx-auto max-w-md space-y-5 px-5 pt-[calc(env(safe-area-inset-top)+2.5rem)]">
        <h1 className="text-[32px]">Cuestionario inicial</h1>
        <p className="text-sm text-muted">Ahora mismo no se puede abrir. Puedes usar la app y rellenarlo más tarde.</p>
        <button onClick={() => void later()} disabled={busy} className="btn-primary w-full">Ir a la app</button>
        {errors.map((e) => <p key={e} role="alert" className="text-sm text-danger">{e}</p>)}
      </main>
    );
  }

  const last = step === TITLES.length - 1;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-[max(env(safe-area-inset-top),1rem)]">
      <div className="-mx-2 flex min-h-11 items-center justify-between">
        {step > 0 || saved ? (
          <button onClick={() => { setErrors([]); if (step > 0) setStep(step - 1); else router.replace("/perfil"); }}
            className="flex min-h-11 items-center gap-1 rounded-full pr-3 text-sm text-muted">
            <ChevronLeft {...ICON} /> Atrás
          </button>
        ) : <span />}
        {!saved && (
          <button onClick={() => void later()} disabled={busy} className="min-h-11 rounded-full px-2 text-sm text-muted">Lo completo luego</button>
        )}
      </div>

      <p className="eyebrow pt-4">Cuestionario inicial · {step + 1} de {TITLES.length}</p>
      <h1 ref={title} tabIndex={-1} className="mt-2 text-[32px] leading-none outline-none">{TITLES[step]}</h1>

      <div className="flex-1 space-y-7 py-7">
        {step === 0 && (
          <>
            <p className="text-sm text-muted">Con estos datos tu entrenadora prepara tu plan. Solo los veis tú y ella.</p>
            <Choice label="Sexo" options={SEXES} value={d.sex} onChange={(sex) => set({ sex })} />
            <Field label="Fecha de nacimiento" type="date" min="1900-01-01" max={localDay()} value={d.birth} onChange={(e) => set({ birth: e.target.value })} />
            <Field label="Altura" unit="cm" type="text" inputMode="decimal" placeholder="165" value={d.height} onChange={(e) => set({ height: e.target.value })} />
            {lastWeight ? (
              <div>
                <p className="eyebrow">Peso actual</p>
                <p className="mt-2 text-sm">{fmtNum(lastWeight.kg)} kg <span className="text-muted">· {fmtBirth(lastWeight.day)}</span></p>
                <p className="mt-1.5 text-xs text-muted">Se actualiza cuando guardas una medición en Progreso.</p>
              </div>
            ) : (
              <Field label="Peso actual" unit="kg" type="text" inputMode="decimal" placeholder="64,5" value={d.weight}
                help="Será tu primera medición en Progreso." onChange={(e) => set({ weight: e.target.value })} />
            )}
          </>
        )}
        {step === 1 && (
          <>
            <Choice label="Tu trabajo es" options={JOBS} value={d.job} onChange={(job) => set({ job })} />
            <Field label="Pasos al día, más o menos" unit="pasos" type="text" inputMode="numeric" placeholder="6.000" value={d.steps}
              help="Mira la media en la app de salud de tu móvil o en tu reloj." onChange={(e) => set({ steps: e.target.value })} />
            {!saved && (
              <Choice label="Agua al día" options={WATER_OPTIONS.map((ml) => ({ value: String(ml), label: `${fmtNum(ml / 1000)} L` }))}
                value={String(water ?? "")} onChange={(v) => setWater(Number(v))} />
            )}
          </>
        )}
        {step === 2 && (
          <>
            <Choice label="Días de entreno por semana" options={["0", "1", "2", "3", "4", "5", "6", "7"].map((n) => ({ value: n, label: n }))}
              value={d.days} onChange={(days) => set({ days })} />
            {d.days !== "0" && (
              <>
                <Field label="Duración de cada sesión" unit="minutos" type="text" inputMode="numeric" placeholder="60" value={d.minutes}
                  onChange={(e) => set({ minutes: e.target.value })} />
                <Choice label="Intensidad" options={INTENSITIES} value={d.intensity} onChange={(intensity) => set({ intensity })} />
              </>
            )}
          </>
        )}
        {step === 3 && (
          <>
            <Choice label="Quiero" options={NEED_GOALS} value={d.goal} onChange={(goal) => set({ goal })} />
            {!saved && (
              <label className="block">
                <span className="eyebrow">Con tus palabras (opcional)</span>
                <textarea value={words} maxLength={GOAL_MAX} rows={3} onChange={(e) => setWords(e.target.value)}
                  placeholder="Por ejemplo: ganar fuerza en las piernas y tener más energía" className="field mt-2" />
              </label>
            )}
          </>
        )}
        {step === 4 && (
          <>
            <p className="text-sm text-muted">Todo opcional.</p>
            {PREFS.map((f) => (
              <label key={f.key} className="block">
                <span className="eyebrow">{f.label}</span>
                <textarea value={prefs[f.key] ?? ""} maxLength={PREF_MAX} rows={2} placeholder={f.placeholder}
                  onChange={(e) => setPrefs({ ...prefs, [f.key]: e.target.value })} className="field mt-2" />
              </label>
            ))}
          </>
        )}
      </div>

      <div role="alert" className="space-y-1 pb-3 text-sm text-danger">{errors.map((e) => <p key={e}>{e}</p>)}</div>
      <button onClick={() => void next()} disabled={busy} className="btn-primary w-full">
        {busy ? "Guardando…" : last ? "Guardar" : "Siguiente"}
      </button>
    </main>
  );
}
