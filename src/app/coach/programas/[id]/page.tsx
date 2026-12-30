"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { deleteRow } from "@/lib/deleteRow";
import { useConfirm } from "@/lib/useConfirm";
import DeleteButton from "@/components/DeleteButton";
import { ArrowDown, ArrowUp, Copy, Dumbbell, Eye, EyeOff, FileDown, MessageSquareText, Plus } from "lucide-react";
import { EmptyState, ICON, PageHeader, chip } from "@/components/ui";
import { PLAN_SELECT, WEEKDAYS } from "@/lib/agenda";
import { DEFAULT_DRAFT, schemeShort } from "@/lib/scheme";
import { NotesEditor } from "@/components/PlanNotes";
import SchemeEditor, { fieldsFrom, schemeOf, type PlanFields } from "@/components/SchemeEditor";

type Program = {
  id: string; title: string; weeks: number; days_per_week: number;
  starts_on: string | null; weekdays: number[] | null; is_template: boolean;
};
type Exercise = { id: string; name: string; muscle_group: string };
type Row = {
  id: string; week: number; day: number; position: number; set_scheme: string;
  set_type: string | null; rest_seconds: number | null; hidden: boolean; exercise_id: string;
  coach_notes: string | null;
};

/** "" → null (la clienta usará 90 s); si no, segundos enteros ≥ 0. */
const parseRest = (v: string): number | null =>
  v.trim() === "" ? null : Math.max(0, Math.round(+v) || 0);

/** Nota para la clienta: "" → null. */
const cleanNote = (v: string): string | null => v.trim() || null;

/** Descanso que verá la clienta si la coach no indica ninguno (igual que en el detalle). */
const DEFAULT_REST = 90;

export default function Constructor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // recién creado desde "Subir documento": aviso y enlace a su plan de comidas
  const search = useSearchParams();
  const imported = search.get("importado") === "1";
  const importedPlan = search.get("plan");
  const from = search.get("from") === "plantillas" ? "?from=plantillas" : ""; // se vuelve a Plantillas
  const [program, setProgram] = useState<Program | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [week, setWeek] = useState(1);
  const [day, setDay] = useState(1);
  const [exId, setExId] = useState("");
  const [fields, setFields] = useState<PlanFields>({ draft: DEFAULT_DRAFT, type: "normal", rest: "90" });
  const [note, setNote] = useState("");
  // fila que se está editando y sus valores (el ejercicio también se puede cambiar)
  const [editing, setEditing] = useState<{
    id: string; exerciseId: string; note: string; fields: PlanFields;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const del = useConfirm(); // borrado con doble toque
  const [loading, setLoading] = useState(true);
  // planificación: fecha de inicio y qué día de la semana es cada Día N
  const [startsOn, setStartsOn] = useState("");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [planMsg, setPlanMsg] = useState<string | null>(null);

  async function load() {
    const sb = getSupabase();
    if (!sb) { setLoading(false); return; }
    const [{ data: p }, { data: ex }, { data: pe }] = await Promise.all([
      sb.from("programs").select(`${PLAN_SELECT},is_template` as const).eq("id", id).maybeSingle(),
      sb.from("exercises").select("id,name,muscle_group").order("name"),
      sb.from("program_exercises").select("id,week,day,position,set_scheme,set_type,rest_seconds,hidden,exercise_id,coach_notes").eq("program_id", id).order("position"),
    ]);
    setProgram(p);
    setStartsOn(p?.starts_on || "");
    // por defecto lunes/miércoles/viernes…, que es lo más habitual
    setWeekdays(
      p?.weekdays?.length
        ? p.weekdays
        : Array.from({ length: p?.days_per_week || 3 }, (_, i) => Math.min(7, i * 2 + 1)),
    );
    setExercises(ex || []);
    setRows(pe || []);
    if (!exId && ex && ex.length) setExId(ex[0].id);
    setLoading(false);
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  const dayRows = rows
    .filter((r) => r.week === week && r.day === day)
    .sort((a, b) => a.position - b.position);

  const exName = (eid: string) => exercises.find((e) => e.id === eid)?.name || "—";

  async function add() {
    setMsg(null);
    if (!exId) { setMsg("Añade primero ejercicios a la biblioteca."); return; }
    const sb = getSupabase();
    if (!sb) return;
    const { error } = await sb.from("program_exercises").insert({
      program_id: id,
      exercise_id: exId,
      week, day,
      // tras el último (aunque haya huecos por borrados)
      position: dayRows.reduce((m, r) => Math.max(m, r.position), 0) + 1,
      set_scheme: schemeOf(fields),
      set_type: fields.type,
      rest_seconds: parseRest(fields.rest),
      coach_notes: cleanNote(note),
    });
    if (error) { setMsg("No se pudo añadir."); return; }
    setNote(""); // la nota es de ese ejercicio: no se arrastra al siguiente
    load();
  }

  async function remove(rowId: string) {
    if (!del.confirm(rowId)) return;
    const sb = getSupabase();
    if (!sb) return;
    const failed = await deleteRow(sb, "program_exercises", rowId, "No se pudo quitar: la clienta ya tiene registros de este ejercicio. Puedes ocultarlo.");
    setMsg(failed);
    if (!failed) load();
  }

  /** Abre (o cierra) el editor de una fila ya añadida. */
  function toggleEdit(row: Row) {
    setMsg(null);
    setEditing((cur) => (cur?.id === row.id
      ? null
      : {
        id: row.id, exerciseId: row.exercise_id, note: row.coach_notes ?? "",
        fields: fieldsFrom(row.set_scheme, row.set_type, row.rest_seconds),
      }));
  }

  /**
   * Guarda ejercicio, series, repeticiones, tipo y descanso de la fila en
   * edición. Es la misma fila (mismo id, posición y nota), así que sus
   * exercise_logs antiguos siguen colgando de ella.
   */
  async function saveEdit() {
    if (!editing) return;
    const sb = getSupabase();
    if (!sb) return;
    const patch = {
      exercise_id: editing.exerciseId,
      set_scheme: schemeOf(editing.fields),
      set_type: editing.fields.type,
      rest_seconds: parseRest(editing.fields.rest),
      coach_notes: cleanNote(editing.note),
    };
    setSaving(true);
    const { error } = await sb.from("program_exercises").update(patch).eq("id", editing.id);
    setSaving(false);
    if (error) { setMsg("No se pudieron guardar los cambios."); return; }
    setRows((rs) => rs.map((r) => (r.id === editing.id ? { ...r, ...patch } : r)));
    setEditing(null);
  }

  /**
   * Sube (-1) o baja (+1) una fila del día: se intercambia con la vecina y
   * todo el día queda numerado 1..n. Solo se envían las filas que cambian.
   */
  async function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= dayRows.length) return;
    const sb = getSupabase();
    if (!sb) return;
    setMsg(null);
    const order = [...dayRows];
    [order[index], order[j]] = [order[j], order[index]];
    const changed = order
      .map((r, k) => ({ id: r.id, position: k + 1, before: r.position }))
      .filter((r) => r.position !== r.before);
    const before = rows;
    setRows((rs) => rs.map((r) => {
      const c = changed.find((x) => x.id === r.id);
      return c ? { ...r, position: c.position } : r;
    }));
    const results = await Promise.all(changed.map((c) =>
      sb.from("program_exercises").update({ position: c.position }).eq("id", c.id)));
    if (results.some((r) => r.error)) {
      setRows(before);
      setMsg("No se pudo cambiar el orden.");
      load();
    }
  }

  /** Oculta o vuelve a mostrar un ejercicio en la app de la clienta. */
  async function toggleHidden(row: Row) {
    const sb = getSupabase();
    if (!sb) return;
    const next = !row.hidden;
    setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, hidden: next } : r)));
    const { error } = await sb.from("program_exercises").update({ hidden: next }).eq("id", row.id);
    if (error) {
      setRows((rs) => rs.map((r) => (r.id === row.id ? { ...r, hidden: row.hidden } : r)));
      setMsg("No se pudo cambiar la visibilidad.");
    }
  }

  /** Ancla el programa al calendario. Sin fecha de inicio, se desancla. */
  async function savePlan() {
    setPlanMsg(null);
    const sb = getSupabase();
    if (!sb || !program) return;
    const clean = weekdays.slice(0, program.days_per_week);
    const { error } = await sb.from("programs").update({
      starts_on: startsOn || null,
      weekdays: startsOn ? clean : null,
    }).eq("id", id);
    if (error) { setPlanMsg("No se pudo guardar la planificación."); return; }
    setPlanMsg(startsOn
      ? "Planificación guardada. La clienta ya ve sus entrenos en el calendario."
      : "Sin fecha de inicio: los entrenos no se anclan a fechas.");
    load();
  }

  async function copyWeekToNext() {
    setMsg(null);
    const sb = getSupabase();
    if (!sb || !program || week >= program.weeks) return;
    const source = rows.filter((r) => r.week === week);
    if (source.length === 0) { setMsg("Esta semana está vacía, nada que copiar."); return; }
    const target = rows.filter((r) => r.week === week + 1);
    if (target.length > 0) { setMsg(`La semana ${week + 1} ya tiene contenido.`); return; }
    const { error } = await sb.from("program_exercises").insert(
      source.map((r) => ({
        program_id: id, exercise_id: r.exercise_id, week: week + 1,
        day: r.day, position: r.position, set_scheme: r.set_scheme, set_type: r.set_type,
        rest_seconds: r.rest_seconds, hidden: r.hidden, coach_notes: r.coach_notes,
      }))
    );
    if (error) setMsg("No se pudo copiar la semana.");
    else { setMsg(`Semana ${week} copiada a la ${week + 1}.`); load(); }
  }

  if (loading) return <p className="text-sm text-muted">Cargando…</p>;
  if (!program) return <p className="text-sm text-muted">Programa no encontrado.</p>;

  return (
    <main className="space-y-8">
      <PageHeader back={from ? "/coach/plantillas" : "/coach/programas"} eyebrow={program.is_template ? "Plantilla de entreno" : "Constructor"} title={program.title}
        right={
          <Link href={`/coach/programas/${id}/pdf?semana=${week}${from && "&from=plantillas"}`} className="chip mt-1 shrink-0 gap-1.5 bg-surface text-ink">
            <FileDown size={16} strokeWidth={1.75} aria-hidden /> Descargar PDF
          </Link>
        }>
        {program.is_template
          ? "Es una plantilla: cambiarla no toca las copias que ya tienen tus clientas."
          : "La clienta verá este programa en su pestaña Entreno al momento; no hay que “publicar”."}
      </PageHeader>

      {imported && (
        <p role="status" className="rounded-xl bg-accent/15 p-3 text-xs">
          {program.is_template ? "Documento guardado como plantilla. La tienes en Plantillas." : "Documento guardado como plantilla. Este es el programa de la clienta: lo que cambies aquí no toca la plantilla."}
          {importedPlan && <> <Link href={`/coach/nutricion/${encodeURIComponent(importedPlan)}${from}`} className="font-medium text-accent underline">Abrir el plan de comidas</Link></>}
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        {/* ---------- Sesión ---------- */}
        <div className="min-w-0 space-y-5">
          <div className="space-y-2">
            <div className="-mx-5 flex gap-1 overflow-x-auto px-5 lg:mx-0 lg:px-0" role="tablist" aria-label="Semanas">
              {Array.from({ length: program.weeks }, (_, i) => i + 1).map((w) => (
                <button key={w} onClick={() => setWeek(w)} role="tab" aria-selected={w === week} className={chip(w === week)}>
                  Semana {w}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Días">
              {Array.from({ length: program.days_per_week }, (_, i) => i + 1).map((d) => (
                <button key={d} onClick={() => setDay(d)} role="tab" aria-selected={d === day} className={chip(d === day)}>
                  Día {d}
                </button>
              ))}
            </div>
          </div>

          <section>
            <p className="eyebrow border-b border-line pb-2">Semana {week} · Día {day} · {dayRows.length} ejercicios</p>
            {dayRows.length === 0 ? (
              <EmptyState icon={Dumbbell}>Sesión vacía. Añade el primer ejercicio.</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {dayRows.map((r, i) => (
                  <li key={r.id} className="py-3">
                    <div className="flex items-center gap-2">
                      <div className="flex shrink-0 flex-col">
                        <button onClick={() => move(i, -1)} disabled={i === 0}
                          aria-label={`Subir ${exName(r.exercise_id)}`} title="Subir"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-muted disabled:opacity-30">
                          <ArrowUp size={16} strokeWidth={1.75} aria-hidden />
                        </button>
                        <button onClick={() => move(i, 1)} disabled={i === dayRows.length - 1}
                          aria-label={`Bajar ${exName(r.exercise_id)}`} title="Bajar"
                          className="flex h-7 w-7 items-center justify-center rounded-full text-muted disabled:opacity-30">
                          <ArrowDown size={16} strokeWidth={1.75} aria-hidden />
                        </button>
                      </div>
                      <span className="figure w-5 shrink-0 text-lg text-muted">{i + 1}</span>
                      <button type="button" onClick={() => toggleEdit(r)} aria-expanded={editing?.id === r.id}
                        aria-label={`Editar ${exName(r.exercise_id)}: ${r.set_type || "normal"}, ${schemeShort(r.set_scheme)}, descanso ${r.rest_seconds ?? DEFAULT_REST} s${r.coach_notes ? ", con nota para la clienta" : ""}`}
                        className={`min-w-0 flex-1 text-left ${r.hidden ? "opacity-50" : ""}`}>
                        <span className="flex items-center gap-2 text-sm font-medium">
                          <span className="truncate">{exName(r.exercise_id)}</span>
                          {r.coach_notes && (
                            <MessageSquareText size={14} strokeWidth={1.75} aria-hidden
                              className="shrink-0 text-accent">
                              <title>Con nota para la clienta</title>
                            </MessageSquareText>
                          )}
                          {r.hidden && (
                            <span className="chip min-h-6 shrink-0 bg-surface px-2.5 text-[10px]">Oculto</span>
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {r.set_type || "normal"} · {schemeShort(r.set_scheme)} · {r.rest_seconds ?? DEFAULT_REST} s
                        </span>
                      </button>
                      <button onClick={() => toggleHidden(r)} aria-pressed={r.hidden}
                        aria-label={`${r.hidden ? "Mostrar" : "Ocultar"} a la clienta: ${exName(r.exercise_id)}`}
                        title={r.hidden ? "Oculto para la clienta" : "Visible para la clienta"}
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${r.hidden ? "bg-surface text-muted" : "text-ink"}`}>
                        {r.hidden ? <EyeOff {...ICON} /> : <Eye {...ICON} />}
                      </button>
                      <DeleteButton armed={del.pending === r.id} onClick={() => remove(r.id)}
                        label={`Quitar ${exName(r.exercise_id)} de la sesión`} />
                    </div>
                    {editing?.id === r.id && (
                      <div className="card mt-3 space-y-3">
                        <div className="space-y-1">
                          <label className="flex items-center gap-2 text-xs text-muted">
                            <span className="w-24 shrink-0">Ejercicio</span>
                            <select value={editing.exerciseId}
                              onChange={(e) => setEditing({ ...editing, exerciseId: e.target.value })}
                              className="field min-w-0 flex-1 bg-raised px-3 py-2">
                              {exercises.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.muscle_group}</option>)}
                            </select>
                          </label>
                          <p className="pl-26 text-[11px] text-muted">El historial de series de esta fila se conserva.</p>
                        </div>
                        <SchemeEditor idPrefix={`edit-${r.id}`} value={editing.fields}
                          onChange={(f) => setEditing({ ...editing, fields: f })} />
                        <NoteField value={editing.note} onChange={(v) => setEditing({ ...editing, note: v })} />
                        {msg && <p className="text-xs text-accent">{msg}</p>}
                        <div className="flex gap-2">
                          <button onClick={saveEdit} disabled={saving} className="btn-primary flex-1">
                            {saving ? "Guardando…" : "Guardar"}
                          </button>
                          <button onClick={() => setEditing(null)} className="chip bg-raised px-5 text-ink">
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* ---------- Lateral: añadir y planificar ---------- */}
        <div className="space-y-5">
          <section className="card space-y-3">
            <p className="eyebrow">Añadir a esta sesión</p>
            <select value={exId} onChange={(e) => setExId(e.target.value)} aria-label="Ejercicio"
              className="field bg-raised">
              {exercises.length === 0 && <option value="">Biblioteca vacía</option>}
              {exercises.map((e) => <option key={e.id} value={e.id}>{e.name} · {e.muscle_group}</option>)}
            </select>
            <SchemeEditor idPrefix="add" value={fields} onChange={setFields} />
            <NoteField value={note} onChange={setNote} />
            {msg && !editing && <p className="text-xs text-accent">{msg}</p>}
            <button onClick={add} className="btn-primary w-full">
              <Plus size={18} strokeWidth={2.25} aria-hidden /> Añadir a la sesión
            </button>
            {week < program.weeks && (
              <button onClick={copyWeekToNext} className="chip w-full justify-center gap-1.5 bg-raised text-ink">
                <Copy size={14} strokeWidth={1.75} aria-hidden /> Copiar semana {week} a la {week + 1}
              </button>
            )}
          </section>

          <section className="card space-y-3">
            <p className="eyebrow">Planificación en el calendario (opcional)</p>
            <p className="text-xs text-muted">
              Con una fecha de inicio y el día de la semana de cada sesión, la clienta ve
              sus entrenos en su agenda y en Inicio le aparece qué le toca hoy.
            </p>
            <label className="flex flex-wrap items-center gap-2 text-xs text-muted">
              Empieza el
              <input type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)}
                className="field w-auto flex-1 bg-raised py-2" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {Array.from({ length: program.days_per_week }, (_, i) => i).map((i) => (
                <label key={i} className="flex items-center gap-2 text-xs text-muted">
                  <span className="eyebrow w-10 shrink-0">Día {i + 1}</span>
                  <select value={weekdays[i] ?? 1}
                    onChange={(e) => setWeekdays((w) => {
                      const next = [...w];
                      next[i] = +e.target.value;
                      return next;
                    })}
                    aria-label={`Día de la semana del Día ${i + 1}`}
                    className="field min-w-0 flex-1 bg-raised px-2 py-2">
                    {WEEKDAYS.map((w) => <option key={w.value} value={w.value}>{w.label}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <button onClick={savePlan} className="btn-primary w-full">Guardar planificación</button>
            {planMsg && <p className="text-xs text-accent">{planMsg}</p>}
          </section>

          <NotesEditor table="programs" id={id} />
        </div>
      </div>
    </main>
  );
}

/** Nota de la coach que la clienta ve encima de las series del ejercicio. */
function NoteField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="block space-y-1 text-xs text-muted">
      <span>Nota para la clienta (opcional)</span>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={2} maxLength={500}
        placeholder="P. ej. baja lento, 3 s en la bajada"
        className="field bg-raised px-3 py-2 text-sm text-ink" />
    </label>
  );
}
