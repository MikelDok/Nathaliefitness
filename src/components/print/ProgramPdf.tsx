"use client";

// PDF del plan semanal de entreno. La coach, cualquier programa o plantilla
// (`programId`); la clienta, el suyo activo. Los ejercicios ocultos no salen.

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import PrintPage, { SheetHeader, SheetNotes, SheetTitle, WeekPicker, weekFrom } from "@/components/print/PrintPage";
import { WEEKDAYS } from "@/lib/agenda";
import { demo } from "@/lib/demo-data";
import { isFreeTextType, schemeShort } from "@/lib/scheme";
import { getSupabase } from "@/lib/supabase";

type Program = {
  id: string; title: string; weeks: number; days_per_week: number; notes: string | null; weekdays: number[] | null; client_id: string | null;
};
type Row = {
  id: string; week: number; day: number; position: number; set_scheme: string; set_type: string | null;
  rest_seconds: number | null; coach_notes: string | null; exercises: { name: string } | null;
};

/** Sin descanso indicado, la app usa 90 s; en cardio y calentamiento no aplica. */
function restLabel(r: Row): string {
  if (r.rest_seconds == null) return isFreeTextType(r.set_type?.toLowerCase()) ? "—" : "90 s";
  return r.rest_seconds === 0 ? "Sin descanso" : `${r.rest_seconds} s`;
}

export default function ProgramPdf({ programId, back }: { programId?: string; back: string }) {
  const search = useSearchParams().get("semana");
  const [program, setProgram] = useState<Program | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [week, setWeek] = useState<number | "all">(1);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) {
      setProgram({ id: "demo", title: demo.program.title, weeks: 1, days_per_week: 1, notes: null, weekdays: null, client_id: null });
      setRows(demo.exercises.map((e, i) => ({
        id: e.id, week: 1, day: 1, position: i, set_scheme: e.scheme, set_type: e.type === "Serie normal" ? "normal" : e.type.toLowerCase(),
        rest_seconds: e.rest, coach_notes: e.note ?? null, exercises: { name: e.name },
      })));
      setState("ready");
      return;
    }
    (async () => {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) { setState("error"); return; }
      const q = sb.from("programs").select("id,title,weeks,days_per_week,notes,weekdays,client_id");
      // la clienta: el mismo que ve en Entreno (el activo o, si no hay, el más reciente)
      const { data: p, error } = await (programId ? q.eq("id", programId) : q.eq("client_id", u.user.id)
        .order("is_active", { ascending: false }).order("created_at", { ascending: false }).limit(1)).maybeSingle();
      if (error) { console.error("[PDF]", error); setState("error"); return; }
      if (!p) { setState("ready"); return; }
      const [pe, who] = await Promise.all([
        sb.from("program_exercises").select("id,week,day,position,set_scheme,set_type,rest_seconds,coach_notes,exercises(name)")
          .eq("program_id", p.id).eq("hidden", false).order("position"),
        p.client_id ? sb.from("profiles").select("full_name").eq("id", p.client_id).maybeSingle() : null,
      ]);
      if (pe.error) { console.error("[PDF]", pe.error); setState("error"); return; }
      setProgram(p);
      setRows(pe.data as unknown as Row[]);
      setName(who?.data?.full_name ?? null);
      setWeek(weekFrom(search, p.weeks, 1));
      setState("ready");
    })();
  }, [programId, search]);

  if (state === "loading") return <p className="text-sm text-muted">Preparando el PDF…</p>;
  if (state === "error") return <p className="text-sm text-danger">No se pudo cargar el programa. Recarga la página.</p>;
  if (!program) return <p className="text-sm text-muted">{programId ? "Programa no encontrado." : "Aún no tienes un programa asignado."}</p>;

  const list = week === "all" ? Array.from({ length: program.weeks }, (_, i) => i + 1) : [week];
  const label = week === "all" ? "Todas las semanas" : program.weeks > 1 ? `Semana ${week}` : null;
  const weekday = (d: number) => WEEKDAYS.find((w) => w.value === program.weekdays?.[d - 1])?.label;

  return (
    <PrintPage back={back} title="Plan de entreno"
      fileName={["Entreno", program.title, label, name].filter(Boolean).join(" - ")}
      waiting={rows.some((r) => list.includes(r.week)) ? null : "Esta semana no tiene ejercicios"}
      options={program.weeks > 1 ? <WeekPicker weeks={program.weeks} value={week} onChange={setWeek} /> : undefined}>
      <SheetHeader kind="Plan de entreno" title={program.title} lines={[name, label]} />
      {list.map((w, i) => {
        const days = [...new Set(rows.filter((r) => r.week === w).map((r) => r.day))].sort((a, b) => a - b);
        return (
          <div key={w} className={i > 0 ? "mt-10 break-before-page print:mt-0" : "mt-5"}>
            {program.weeks > 1 && <SheetTitle>Semana {w}</SheetTitle>}
            {days.length === 0 && <p className="mt-3 text-muted">Sin ejercicios.</p>}
            {days.map((d) => (
              <section key={d} className="mt-4 break-inside-avoid">
                <h3 className="break-after-avoid font-display text-[13pt] font-bold uppercase text-accent">
                  Día {d}{weekday(d) && ` · ${weekday(d)}`}
                </h3>
                <table className="mt-1 w-full border-collapse text-left align-top">
                  <thead>
                    <tr className="border-b border-ink">
                      <th className="py-1 pr-3">Ejercicio</th>
                      <th className="w-[26%] py-1 pr-3">Series × reps</th>
                      <th className="w-[18%] py-1">Descanso</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.filter((r) => r.week === w && r.day === d).sort((a, b) => a.position - b.position).map((r) => (
                      <tr key={r.id} className="break-inside-avoid border-b border-line align-top">
                        <td className="py-1.5 pr-3">
                          <span className="font-bold">{r.exercises?.name || "Ejercicio"}</span>
                          {r.set_type && r.set_type !== "normal" && <span className="text-muted"> · {r.set_type}</span>}
                          {r.coach_notes?.trim() && <span className="block whitespace-pre-line text-muted">{r.coach_notes.trim()}</span>}
                        </td>
                        <td className="py-1.5 pr-3">{schemeShort(r.set_scheme)}</td>
                        <td className="py-1.5">{restLabel(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))}
          </div>
        );
      })}
      <SheetNotes text={program.notes} />
    </PrintPage>
  );
}
