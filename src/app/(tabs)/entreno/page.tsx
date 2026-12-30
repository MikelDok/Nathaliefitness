"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarX2, ChevronRight, Dumbbell, FileDown, MessageSquareText, PersonStanding } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { requireAuth } from "@/lib/config";
import { localDay } from "@/lib/dates";
import { demo } from "@/lib/demo-data";
import { CheckDot, EmptyState, ICON, PageHeader, chip } from "@/components/ui";
import MuscleDay from "@/components/MuscleDay";
import PlanNotes from "@/components/PlanNotes";
import { allDrafts, flushDrafts, toSets } from "@/lib/logDraft";
import { schemeShort } from "@/lib/scheme";

/** Acceso a la guía de ejercicios (cabecera de Entreno). */
const guiaLink = (
  <Link href="/guia" className="chip mt-1 shrink-0 gap-1.5 bg-surface text-ink">
    <PersonStanding size={16} strokeWidth={1.75} aria-hidden /> Guía
  </Link>
);

type Program = { id: string; title: string; weeks: number; days_per_week: number; notes: string | null };
type Row = {
  id: string; week: number; day: number; position: number;
  set_scheme: string; set_type: string | null; coach_notes: string | null;
  exercises: { name: string; muscle_group: string } | null;
};

/** Fila plana de ejercicio: check, nombre en sans 500, detalle en muted. */
function ExerciseRow({ href, name, detail, done, note }: {
  href: string; name: string; detail: string; done: boolean;
  /** tiene nota de la entrenadora (se lee en el detalle) */
  note?: boolean;
}) {
  return (
    <Link href={href} className="flex items-center gap-3 py-3.5"
      aria-label={`${name}${note ? " · con nota de tu entrenadora" : ""}${done ? " · completado hoy" : ""}`}>
      <CheckDot on={done} />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 font-medium">
          <span className="truncate">{name}</span>
          {note && <MessageSquareText size={14} strokeWidth={1.75} aria-hidden className="shrink-0 text-accent" />}
        </p>
        <p className="mt-0.5 truncate text-xs text-muted">{detail}</p>
      </div>
      <ChevronRight {...ICON} className="shrink-0 text-muted" />
    </Link>
  );
}

export default function Entreno() {
  const [program, setProgram] = useState<Program | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [doneIds, setDoneIds] = useState<Set<string>>(new Set());
  const [week, setWeek] = useState(1);
  const [day, setDay] = useState(1);
  const [loading, setLoading] = useState(requireAuth);

  useEffect(() => {
    if (!requireAuth) return;
    const sb = getSupabase();
    if (!sb) { setLoading(false); return; }
    (async () => {
      const { data: u } = await sb.auth.getUser();
      const uid = u.user?.id;
      if (!uid) { setLoading(false); return; }
      // el programa que la entrenadora ha marcado como activo; si no hay
      // ninguno (datos antiguos), cae al más reciente por created_at
      const { data: p } = await sb
        .from("programs")
        .select("id,title,weeks,days_per_week,notes")
        .eq("client_id", uid)
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1).maybeSingle();
      if (!p) { setLoading(false); return; }
      setProgram(p);
      // series guardadas sin conexión: se envían antes de mirar qué está hecho hoy
      await flushDrafts(sb, uid);
      const today = localDay();
      const [{ data: pe }, { data: logs }] = await Promise.all([
        sb.from("program_exercises")
          .select("id,week,day,position,set_scheme,set_type,coach_notes,exercises(name,muscle_group)")
          .eq("program_id", p.id).eq("hidden", false).order("position"),
        sb.from("exercise_logs")
          .select("program_exercise_id")
          .eq("client_id", uid)
          .eq("performed_at", today),
      ]);
      setRows((pe as unknown as Row[]) || []);
      // hecho = registrado hoy (desde la primera serie), también si sigue pendiente de enviar
      const pending = allDrafts().filter((d) => d.day === today && toSets(d.rows).length).map((d) => d.peId);
      setDoneIds(new Set([...(logs || []).map((l) => l.program_exercise_id), ...pending]));
      setLoading(false);
    })();
  }, []);

  // ---- Modo demo ----
  if (!requireAuth) {
    const p = demo.program;
    return (
      <main className="space-y-7">
        <PageHeader eyebrow="Entrenamiento" title={p.title} right={guiaLink} />
        <div className="space-y-2">
          <div className="-mx-5 flex gap-1 overflow-x-auto px-5">
            {p.weeks.map((w) => (
              <span key={w} className={chip(w === p.currentWeek)}>Semana {w}</span>
            ))}
          </div>
          <div className="flex gap-1">
            {p.days.map((d) => (
              <span key={d} className={chip(d === p.currentDay)}>Día {d}</span>
            ))}
          </div>
        </div>
        <MuscleDay label="Este día trabajas" groups={demo.exercises.map((e) => e.muscle)} />
        <section>
          <p className="eyebrow border-b border-line pb-2">{demo.exercises.length} ejercicios</p>
          <ul className="divide-y divide-line">
            {demo.exercises.map((e) => (
              <li key={e.id}>
                <ExerciseRow href={`/ejercicio/${e.id}`} name={e.name}
                  detail={`${e.muscle} · ${e.type} · ${schemeShort(e.scheme)}`} done={e.done} note={!!e.note} />
              </li>
            ))}
          </ul>
        </section>
      </main>
    );
  }

  // ---- Modo real ----
  if (loading) return <main><p className="text-sm text-muted">Cargando tu programa…</p></main>;

  if (!program) {
    return (
      <main className="space-y-7">
        <PageHeader eyebrow="Entrenamiento" title="Tu programa" right={guiaLink} />
        <EmptyState icon={CalendarX2}>
          Tu entrenadora aún no te ha asignado un programa. Aparecerá aquí en cuanto lo cree.
        </EmptyState>
      </main>
    );
  }

  const dayRows = rows.filter((r) => r.week === week && r.day === day).sort((a, b) => a.position - b.position);

  return (
    <main className="space-y-7">
      <PageHeader eyebrow="Entrenamiento" title={program.title} right={
        <div className="flex shrink-0 flex-col items-end gap-1">
          {guiaLink}
          <Link href={`/entreno/pdf?semana=${week}`} aria-label="Descargar PDF del entreno" className="chip shrink-0 gap-1.5 bg-surface text-ink">
            <FileDown size={16} strokeWidth={1.75} aria-hidden /> PDF
          </Link>
        </div>
      } />

      <div className="space-y-2">
        <div className="-mx-5 flex gap-1 overflow-x-auto px-5" role="tablist" aria-label="Semanas">
          {Array.from({ length: program.weeks }, (_, i) => i + 1).map((w) => (
            <button key={w} onClick={() => setWeek(w)} role="tab" aria-selected={w === week} className={chip(w === week)}>
              Semana {w}
            </button>
          ))}
        </div>
        <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="Días">
          {Array.from({ length: program.days_per_week }, (_, i) => i + 1).map((d) => (
            <button key={d} onClick={() => setDay(d)} role="tab" aria-selected={d === day} className={chip(d === day)}>
              Día {d}
            </button>
          ))}
        </div>
      </div>

      <MuscleDay label="Este día trabajas" groups={dayRows.map((r) => r.exercises?.muscle_group)} />

      {dayRows.length === 0 ? (
        <EmptyState icon={Dumbbell}>Esta sesión aún no tiene ejercicios.</EmptyState>
      ) : (
        <section>
          <p className="eyebrow border-b border-line pb-2">{dayRows.length} ejercicios</p>
          <ul className="divide-y divide-line">
            {dayRows.map((r) => (
              <li key={r.id}>
                <ExerciseRow href={`/ejercicio/${r.id}`} name={r.exercises?.name || "Ejercicio"}
                  detail={`${r.exercises?.muscle_group ?? ""} · ${r.set_type || "normal"} · ${schemeShort(r.set_scheme)}`}
                  done={doneIds.has(r.id)} note={!!r.coach_notes?.trim()} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <PlanNotes text={program.notes} />
    </main>
  );
}
