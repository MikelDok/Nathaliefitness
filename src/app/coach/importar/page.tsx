"use client";

// Subir un documento (PDF o Word .docx) y convertirlo en un programa y un
// plan de comidas: siempre como plantilla y, si se elige una clienta, además
// su copia. El archivo se lee en el navegador y no se sube a ningún sitio.
// Nada se guarda hasta que la coach revisa y pulsa Guardar.

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronRight, FileUp, Link2, TriangleAlert } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { PageHeader, chip } from "@/components/ui";
import { DEMO_CLIENTS } from "@/lib/demo-data";
import { MEAL_SLOTS, sortBySlot } from "@/lib/meals";
import { MUSCLE_GROUPS } from "@/lib/muscles";
import { schemeShort } from "@/lib/scheme";
import {
  TRAINING_TIPS, WEEKDAY_LABELS, matchExercise, parseDocument, type ParsedPlan,
} from "@/lib/importPlan";
import { readDocxFile } from "@/lib/docxPages";
import { readPdfFile } from "@/lib/pdfPages";
import { saveImport, type ImportResult, type ImportRow } from "@/lib/importSave";

type Client = { id: string; full_name: string };
type LibExercise = { id: string; name: string; muscle_group: string };
type Row = ImportRow & { source: string; similar: LibExercise | null };
type Active = { program: string | null; mealPlan: string | null };

const TEMPLATE = "template";
const MAX_MB = 20;
const monthName = () => {
  const s = new Date().toLocaleDateString("es-ES", { month: "long", year: "numeric" }).replace(" de ", " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// useSearchParams en una página estática necesita Suspense
export default function Page() {
  return <Suspense><Importar /></Suspense>;
}

function Importar() {
  const fromTemplates = useSearchParams().get("from") === "plantillas";
  const [clients, setClients] = useState<Client[]>([]);
  const [library, setLibrary] = useState<LibExercise[]>([]);
  const router = useRouter();
  const [me, setMe] = useState("");
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [fileName, setFileName] = useState("");
  const [reading, setReading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [plan, setPlan] = useState<ParsedPlan | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [slots, setSlots] = useState<string[]>([]);
  /** nombres propuestos para las comidas sin título: propuesto → el que deja la coach */
  const [names, setNames] = useState<Record<string, string>>({});

  const [dest, setDest] = useState("");
  const [active, setActive] = useState<Active | null>(null);
  const [activate, setActivate] = useState(true);
  const [withProgram, setWithProgram] = useState(true);
  const [withMeals, setWithMeals] = useState(true);
  const [programTitle, setProgramTitle] = useState("");
  const [mealTitle, setMealTitle] = useState("");
  const [weeks, setWeeks] = useState(4);
  const [trainingNotes, setTrainingNotes] = useState("");
  const [mealNotes, setMealNotes] = useState("");
  const [week, setWeek] = useState(1);
  const [day, setDay] = useState(1);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Extract<ImportResult, { ok: true }> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setClients(DEMO_CLIENTS); setReady(true); return; }
    (async () => {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) { setReady(true); return; }
      setMe(u.user.id);
      const [cl, ex] = await Promise.all([
        sb.from("profiles").select("id,full_name").eq("coach_id", u.user.id).eq("role", "client").order("full_name"),
        sb.from("exercises").select("id,name,muscle_group").eq("coach_id", u.user.id).order("name"),
      ]);
      // sin la biblioteca se crearían ejercicios repetidos: mejor no seguir
      if (cl.error || ex.error) {
        console.error("[Importar]", cl.error ?? ex.error);
        setLoadError("No se han podido cargar tus clientas y ejercicios. Recarga la página.");
        return;
      }
      setClients(cl.data || []);
      setLibrary(ex.data || []);
      setReady(true);
    })();
  }, []);

  // qué tiene activo ahora la clienta elegida
  useEffect(() => {
    setActive(null); setActivate(true);
    const sb = getSupabase();
    if (!sb || !dest || dest === TEMPLATE) return;
    let current = true;
    Promise.all([
      sb.from("programs").select("title").eq("client_id", dest).eq("is_active", true).maybeSingle(),
      sb.from("meal_plans").select("title").eq("client_id", dest).eq("is_active", true).maybeSingle(),
    ]).then(([p, m]) => {
      if (current && !p.error && !m.error) setActive({ program: p.data?.title ?? null, mealPlan: m.data?.title ?? null });
    });
    return () => { current = false; };
  }, [dest]);

  async function pick(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = ""; // permite volver a elegir el mismo
    if (!file) return;
    setMsg(null); setPlan(null); setDone(null);
    setFileName(file.name);
    const word = /\.docx$/i.test(file.name);
    if (/\.doc$/i.test(file.name)) { setMsg("Es un Word antiguo (.doc). Guárdalo como .docx o PDF."); return; }
    if (!word && !/\.pdf$/i.test(file.name)) { setMsg("Tiene que ser un PDF o un Word (.docx)."); return; }
    if (file.size > MAX_MB * 1024 * 1024) { setMsg(`El archivo pasa de ${MAX_MB} MB.`); return; }
    setReading(true);
    try {
      const doc = word ? await readDocxFile(file) : { pages: await readPdfFile(file), images: 0 };
      const parsed = parseDocument(doc.pages);
      if (doc.images) {
        parsed.warnings.push("El documento lleva imágenes: si tienen texto, no se puede leer. Si es el tuyo de siempre (calentamiento, progresión…), añádelo con el enlace que hay bajo las indicaciones del entreno.");
      }
      if (!parsed.meals.length && !parsed.days.length) {
        setMsg("No he encontrado ni la tabla de comidas (de lunes a domingo) ni las de entreno (Series, Repeticiones, Descanso). Si es un escaneo o una foto, no se puede leer.");
        return;
      }
      setPlan(parsed);
      setRows(parsed.days.flatMap((d, i) => d.exercises.map((e, k) => {
        const { exact, similar } = matchExercise(e.name, library);
        return {
          day: i + 1, position: k + 1, exerciseId: exact?.id ?? null, name: e.name, muscle: e.muscle,
          scheme: e.scheme, rest: e.rest, note: e.note, source: e.source, similar,
        };
      })));
      setSlots(parsed.slots);
      setNames(Object.fromEntries(parsed.meals.filter((m) => m.derivedName).map((m) => [m.name, m.name])));
      setTrainingNotes(parsed.trainingNotes); setMealNotes(parsed.mealNotes);
      setProgramTitle(`Entrenamiento · ${monthName()}`); setMealTitle(`Nutrición · ${monthName()}`);
      setWithProgram(parsed.days.length > 0); setWithMeals(parsed.meals.length > 0);
      setWeek(1); setDay(parsed.meals.map((m) => m.day).sort((a, b) => a - b)[0] ?? 1);
    } catch (e) {
      console.error("[Importar]", e);
      setMsg("No se ha podido leer el documento. Comprueba que se abre bien y que no tiene contraseña.");
    } finally {
      setReading(false);
    }
  }

  /** Cambia un ejercicio en todas las filas con el mismo nombre. */
  const patchExercise = (name: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.name === name ? { ...r, ...patch } : r)));

  const newCount = useMemo(
    () => new Set(rows.filter((r) => !r.exerciseId).map((r) => r.name.toLowerCase())).size, [rows]);
  const client = clients.find((c) => c.id === dest);
  const mealName = (m: ParsedPlan["meals"][number]) => (m.derivedName && names[m.name]?.trim()) || m.name;
  const duplicateSlots = new Set(slots).size !== slots.length;

  async function save() {
    if (!plan) return;
    setMsg(null);
    if (!dest) { setMsg("Elige para quién es."); return; }
    if (!withProgram && !withMeals) { setMsg("Marca al menos una parte: entrenamiento o nutrición."); return; }
    if ((withProgram && !programTitle.trim()) || (withMeals && !mealTitle.trim())) { setMsg("Falta un título."); return; }
    const sb = getSupabase();
    if (!sb) { setMsg("En la demo no se guarda. Con tu cuenta se crearían aquí el programa y el plan."); return; }
    if (!me) { setMsg("Inicia sesión como entrenadora para guardar."); return; }
    setSaving(true);
    let leaving = false;
    try {
      const r = await saveImport(sb, {
        coachId: me, clientId: dest === TEMPLATE ? null : dest, activate,
        program: withProgram
          ? { title: programTitle, weeks, days: plan.days.length, notes: trainingNotes, rows } : null,
        mealPlan: withMeals
          ? { title: mealTitle, weeks: plan.mealWeeks, notes: mealNotes, slots, meals: plan.meals.map((m) => ({ ...m, name: mealName(m) })) } : null,
      });
      if (!r.ok) { setMsg(r.error); return; }
      // con avisos se queda aquí para leerlos; si no, se abre lo que se ha creado
      if (r.warnings.length) { setDone(r); setPlan(null); window.scrollTo({ top: 0 }); return; }
      leaving = true;
      router.push(r.programId
        ? `/coach/programas/${r.programId}?importado=1${r.mealPlanId ? `&plan=${r.mealPlanId}` : ""}${fromTemplates ? "&from=plantillas" : ""}`
        : `/coach/nutricion/${r.mealPlanId}${fromTemplates ? "?from=plantillas" : ""}`);
    } catch (e) {
      console.error("[Importar]", e);
      setMsg("Se ha cortado la conexión al guardar. Mira en Plantillas si se ha creado algo antes de repetirlo.");
    } finally {
      if (!leaving) setSaving(false); // al salir, el botón sigue bloqueado: no se guarda dos veces
    }
  }

  const dayMeals = plan
    ? sortBySlot(plan.meals.filter((m) => m.week === week && m.day === day).map((m) => ({ ...m, name: mealName(m), slot: slots[m.row] ?? "Comida" })))
    : [];

  return (
    <main className="space-y-8">
      <PageHeader back={fromTemplates ? "/coach/plantillas" : "/coach/programas"} eyebrow="Entreno y nutrición" title="Subir documento">
        Sube un PDF o un Word (.docx) y se guarda como plantilla de entreno y de nutrición, que luego puedes editar. Si eliges una clienta, se le carga además su copia.
      </PageHeader>

      {loadError && <p role="alert" className="text-sm text-danger">{loadError}</p>}

      {done && (
        <section className="card space-y-3" role="status">
          <p className="font-medium">Guardado como plantilla{client ? ` y copiado para ${client.full_name}` : ""}.</p>
          {done.warnings.map((w) => <p key={w} className="text-sm text-danger">{w}</p>)}
          <ul className="divide-y divide-line">
            {done.programId && <DoneLink href={`/coach/programas/${done.programId}`}>Abrir el programa</DoneLink>}
            {done.mealPlanId && <DoneLink href={`/coach/nutricion/${done.mealPlanId}`}>Abrir el plan de comidas</DoneLink>}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input ref={inputRef} type="file" accept="application/pdf,.pdf,.docx,.doc,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" tabIndex={-1}
          aria-label="Documento en PDF o Word" onChange={(e) => void pick(e.target.files?.[0])} />
        <button onClick={() => inputRef.current?.click()} disabled={!ready || reading}
          className={plan ? "chip gap-1.5 bg-surface text-ink" : "btn-primary disabled:opacity-60"}>
          <FileUp size={18} strokeWidth={2} aria-hidden /> {reading ? "Leyendo…" : plan || done ? "Elegir otro documento" : "Elegir PDF o Word"}
        </button>
        {fileName && !done && <span className="min-w-0 truncate text-xs text-muted">{fileName}</span>}
      </div>
      {!plan && msg && <p role="alert" className="text-sm text-danger">{msg}</p>}

      {plan && (
        <>
          {plan.warnings.length > 0 && (
            <section className="space-y-2">
              <h2 className="eyebrow flex items-center gap-1.5 border-b border-line pb-2">
                <TriangleAlert size={14} strokeWidth={2} aria-hidden /> Revisa esto
              </h2>
              <ul className="list-outside list-disc space-y-1.5 pl-4 text-sm">
                {plan.warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </section>
          )}

          <div className="grid gap-8 lg:grid-cols-2">
            {/* ---------- Entrenamiento ---------- */}
            {plan.days.length > 0 && (
              <section className="min-w-0 space-y-4">
                <PartHeader on={withProgram} onChange={setWithProgram}
                  title="Entrenamiento" detail={`${plan.days.length} días · ${rows.length} ejercicios`} />
                {withProgram && (
                  <>
                    <label className="block text-xs text-muted">
                      Nombre de la plantilla{client && " y de la copia que ve la clienta"}
                      <input value={programTitle} onChange={(e) => setProgramTitle(e.target.value)} className="field mt-1 text-ink" />
                    </label>
                    <label className="flex items-center gap-3 text-sm">
                      Semanas
                      <input type="number" min={1} max={12} value={weeks}
                        onChange={(e) => setWeeks(Math.min(12, Math.max(1, Math.round(+e.target.value) || 1)))}
                        className="field figure w-20 px-2 py-2 text-center text-base" />
                      <span className="text-xs text-muted">Se repiten los mismos días cada semana.</span>
                    </label>
                    {newCount > 0 && (
                      <p className="text-xs text-muted">
                        {newCount === 1 ? "1 ejercicio no está" : `${newCount} ejercicios no están`} en tu biblioteca y se {newCount === 1 ? "creará" : "crearán"} sin vídeo.
                        Si ya lo tienes con otro nombre, elígelo en la lista.
                      </p>
                    )}
                    {plan.days.map((d, i) => (
                      <div key={i}>
                        <h3 className="eyebrow border-b border-line pb-2">Día {i + 1}{d.title && ` · ${d.title}`}</h3>
                        <ul className="divide-y divide-line">
                          {rows.filter((r) => r.day === i + 1).map((r) => (
                            <li key={r.position} className="space-y-2 py-3">
                              <div>
                                <p className="text-sm font-medium">{r.name}</p>
                                <p className="mt-0.5 text-xs text-muted">
                                  {schemeShort(r.scheme)}{r.rest != null && ` · descanso ${r.rest} s`}
                                </p>
                                {r.note && <p className="mt-0.5 whitespace-pre-line text-xs text-accent">{r.note}</p>}
                              </div>
                              <div className="flex gap-2">
                                <select value={r.exerciseId ?? ""} aria-label={`Ejercicio de la biblioteca para ${r.name}`}
                                  onChange={(e) => patchExercise(r.name, { exerciseId: e.target.value || null })}
                                  className="field min-w-0 flex-1 px-3 py-2 text-xs">
                                  <option value="">Crear nuevo</option>
                                  {library.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                                </select>
                                {!r.exerciseId && (
                                  <select value={r.muscle} aria-label={`Grupo muscular de ${r.name}`}
                                    onChange={(e) => patchExercise(r.name, { muscle: e.target.value })}
                                    className="field w-32 shrink-0 px-3 py-2 text-xs">
                                    {MUSCLE_GROUPS.map((m) => <option key={m}>{m}</option>)}
                                  </select>
                                )}
                              </div>
                              {!r.exerciseId && r.similar && (
                                <button onClick={() => patchExercise(r.name, { exerciseId: r.similar!.id })}
                                  className="flex items-center gap-1.5 text-left text-xs font-medium text-accent underline underline-offset-2">
                                  <Link2 size={14} strokeWidth={1.75} aria-hidden className="shrink-0" /> Usar “{r.similar.name}”, que ya tienes
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                    <Notes label="Indicaciones del entreno" value={trainingNotes} onChange={setTrainingNotes} />
                    {!trainingNotes.includes(TRAINING_TIPS) && (
                      <button onClick={() => setTrainingNotes((t) => [t.trim(), TRAINING_TIPS].filter(Boolean).join("\n\n"))}
                        className="text-xs font-medium text-accent underline underline-offset-2">
                        Añadir tu texto de calentamiento, repeticiones y progresión
                      </button>
                    )}
                  </>
                )}
              </section>
            )}

            {/* ---------- Nutrición ---------- */}
            {plan.meals.length > 0 && (
              <section className="min-w-0 space-y-4">
                <PartHeader on={withMeals} onChange={setWithMeals} title="Nutrición"
                  detail={`${plan.mealWeeks > 1 ? `${plan.mealWeeks} semanas · ` : ""}${plan.meals.length} comidas`} />
                {withMeals && (
                  <>
                    <label className="block text-xs text-muted">
                      Nombre de la plantilla{client && " y de la copia que ve la clienta"}
                      <input value={mealTitle} onChange={(e) => setMealTitle(e.target.value)} className="field mt-1 text-ink" />
                    </label>
                    <div className="space-y-2">
                      <p className="text-xs text-muted">
                        {plan.slotsFromDoc
                          ? "Comidas de cada fila de la tabla:"
                          : "El documento no pone el nombre de cada comida. He supuesto este orden, cámbialo si no es así:"}
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {slots.map((s, i) => (
                          <label key={i} className="text-xs text-muted">
                            Fila {i + 1}
                            <select value={s} onChange={(e) => setSlots(slots.map((x, k) => (k === i ? e.target.value : x)))}
                              className="field mt-1 px-3 py-2 text-ink">
                              {MEAL_SLOTS.map((m) => <option key={m}>{m}</option>)}
                            </select>
                          </label>
                        ))}
                      </div>
                      {duplicateSlots && <p className="text-xs text-danger">Hay dos filas con la misma comida.</p>}
                    </div>
                    {Object.keys(names).length > 0 && (
                      <div className="space-y-2">
                        <p className="text-xs text-muted">
                          Comidas sin nombre en el documento. Te propongo uno por sus alimentos, cámbialo si quieres:
                        </p>
                        {Object.keys(names).map((k) => (
                          <input key={k} value={names[k]} placeholder={k} aria-label={`Nombre para ${k}`}
                            onChange={(e) => setNames({ ...names, [k]: e.target.value })}
                            className="field px-3 py-2 text-sm" />
                        ))}
                      </div>
                    )}
                    {plan.mealWeeks > 1 && (
                      <div className="flex flex-wrap gap-1" role="group" aria-label="Semanas">
                        {Array.from({ length: plan.mealWeeks }, (_, i) => i + 1).map((w) => (
                          <button key={w} onClick={() => setWeek(w)} aria-pressed={w === week} className={chip(w === week)}>Semana {w}</button>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1" role="group" aria-label="Días">
                      {WEEKDAY_LABELS.map((l, i) => (
                        <button key={l} onClick={() => setDay(i + 1)} aria-pressed={day === i + 1} aria-label={l}
                          className={chip(day === i + 1)}>{l.slice(0, 3)}</button>
                      ))}
                    </div>
                    {dayMeals.length === 0 ? <p className="text-sm text-muted">Sin comidas este día.</p> : (
                      <ul className="divide-y divide-line">
                        {dayMeals.map((m) => (
                          <li key={m.row} className="py-3">
                            <p className="eyebrow">{m.slot}</p>
                            <p className="mt-1 text-sm font-medium">{m.name}</p>
                            {m.ingredients.length > 0 && (
                              <ul className="mt-1 list-inside list-disc text-xs text-muted">
                                {m.ingredients.map((g, k) => <li key={k}>{g}</li>)}
                              </ul>
                            )}
                            {m.instructions && <p className="mt-1 whitespace-pre-line text-xs text-muted">{m.instructions}</p>}
                          </li>
                        ))}
                      </ul>
                    )}
                    <Notes label="Indicaciones de nutrición" value={mealNotes} onChange={setMealNotes} />
                    <p className="text-xs text-muted">El documento no trae kcal ni macros: quedan vacías y puedes añadirlas en el editor.</p>
                  </>
                )}
              </section>
            )}
          </div>

          {/* ---------- Guardar ---------- */}
          <section className="card mx-auto max-w-xl space-y-3">
            <label className="block text-sm">
              Para quién es
              <select value={dest} onChange={(e) => setDest(e.target.value)} className="field mt-1 bg-raised">
                <option value="">Elige una clienta</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
                <option value={TEMPLATE}>Nadie: solo la plantilla</option>
              </select>
              <span className="mt-1 block text-xs text-muted">La plantilla se guarda siempre, elijas lo que elijas.</span>
            </label>
            {client && active && (
              <p className="text-xs text-muted">
                Ahora ve: {active.program ? `entreno “${active.program}”` : "ningún entreno activo"} y {active.mealPlan ? `comidas “${active.mealPlan}”` : "ningún plan de comidas"}.
                {(!active.program || !active.mealPlan) && " Lo que no tenga lo verá en cuanto guardes."}
              </p>
            )}
            {client && (
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" checked={activate} onChange={(e) => setActivate(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-ink)]" />
                <span>
                  Que lo vea ya
                  <span className="block text-xs text-muted">Sustituye a lo que tenga activo, que no se borra. Sin marcar, queda en preparación.</span>
                </span>
              </label>
            )}
            {msg && <p role="alert" className="text-sm text-danger">{msg}</p>}
            <button onClick={save} disabled={saving} className="btn-primary w-full disabled:opacity-60">
              {saving ? "Guardando…" : "Guardar"}
            </button>
          </section>
        </>
      )}
    </main>
  );
}

function DoneLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="flex items-center justify-between py-3 text-sm">
        {children} <ChevronRight size={18} strokeWidth={1.75} aria-hidden className="text-muted" />
      </Link>
    </li>
  );
}

/** Título de cada parte, con su casilla para no importarla. */
function PartHeader({ on, onChange, title, detail }: {
  on: boolean; onChange: (v: boolean) => void; title: string; detail: string;
}) {
  return (
    <label className="flex items-center gap-3">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-5 shrink-0 accent-[var(--color-ink)]" />
      <span className="min-w-0">
        <span className="block font-display text-xl font-bold uppercase">{title}</span>
        <span className="block text-xs text-muted">{detail}</span>
      </span>
    </label>
  );
}

function Notes({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-xs text-muted">
      {label} (las lee la clienta)
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={8} className="field mt-1 text-sm text-ink" />
    </label>
  );
}
