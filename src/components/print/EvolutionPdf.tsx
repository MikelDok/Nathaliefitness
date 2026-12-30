"use client";

// Informe de evolución: peso, medidas y fotos de un rango de fechas.
//  - coach (`clientId`): SOLO las fotos que la clienta marcó como compartidas
//    (se filtra aquí y lo garantiza la RLS, tabla y bucket)
//  - clienta (sin `clientId`): su propio informe, con todas sus fotos

import { useEffect, useMemo, useState } from "react";
import PrintPage, { SheetHeader, SheetTitle } from "@/components/print/PrintPage";
import { chip } from "@/components/ui";
import { localDay } from "@/lib/dates";
import { demoMeasurements } from "@/lib/demo-data";
import { SELECT, shortLabel, usedFields, type Measurement } from "@/lib/measurements";
import { RANGES, fmtDelta, fmtLongDate, fmtNum, fmtShortDate, parseDay, seriesOf, type Point } from "@/lib/progress";
import { getSupabase } from "@/lib/supabase";

type Photo = { id: string; taken_at: string; angle: string; storage_path: string };
const ANGLES = [["front", "Frente"], ["side", "Lado"], ["back", "Espalda"]] as const;
/** Segundos que valen las URLs firmadas: lo justo para que carguen. */
const SIGNED_SECONDS = 120;
/** Mediciones por tabla: así caben en vertical a 11 pt. */
const PER_TABLE = 5;

export default function EvolutionPdf({ clientId, back }: { clientId?: string; back: string }) {
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Measurement[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [all, setAll] = useState(false);
  // por ruta: URL firmada, y si la imagen ya ha cargado o ha fallado
  const [urls, setUrls] = useState<Record<string, string | null>>({});
  const [settled, setSettled] = useState<Record<string, "ok" | "failed">>({});

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setRows(demoMeasurements()); setName("Laura"); setState("ready"); return; }
    (async () => {
      const { data: u } = await sb.auth.getUser();
      const id = clientId ?? u.user?.id;
      if (!id) { setState("error"); return; }
      const ph = sb.from("progress_photos").select("id,taken_at,angle,storage_path").eq("client_id", id);
      const [p, ms, list] = await Promise.all([
        sb.from("profiles").select("full_name").eq("id", id).maybeSingle(),
        sb.from("measurements").select(SELECT).eq("client_id", id).order("measured_at"),
        (clientId ? ph.eq("shared_with_coach", true) : ph).order("taken_at").order("storage_path"),
      ]);
      const error = p.error ?? ms.error ?? list.error;
      if (error) { console.error("[PDF]", error); setState("error"); return; }
      setName(p.data?.full_name || "");
      setRows(ms.data as unknown as Measurement[]);
      setPhotos(list.data as Photo[]);
      setState("ready");
    })();
  }, [clientId]);

  const inRange = (day: string) => (!from || day.slice(0, 10) >= from) && (!to || day.slice(0, 10) <= to);
  // la primera y la última de cada ángulo: de frente con de frente, no con espalda
  const groups = useMemo(() => {
    const list = photos.filter((p) => inRange(p.taken_at));
    const known = ANGLES.map(([value, label]) => ({ label, photos: list.filter((p) => p.angle === value) }));
    const other = { label: "Otras", photos: list.filter((p) => !ANGLES.some(([v]) => v === p.angle)) };
    return [...known, other].filter((g) => g.photos.length)
      .map((g) => ({ ...g, photos: all || g.photos.length < 3 ? g.photos : [g.photos[0], g.photos[g.photos.length - 1]] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, from, to, all]);
  const paths = groups.flatMap((g) => g.photos.map((p) => p.storage_path)).join("\n");

  // se firman de nuevo al cambiar la selección: las anteriores pueden haber caducado
  useEffect(() => {
    setUrls({}); setSettled({});
    const sb = getSupabase();
    if (!sb || !paths) return;
    let alive = true;
    const list = paths.split("\n");
    const apply = (get: (i: number) => string | null) => {
      if (alive) setUrls(Object.fromEntries(list.map((p, i) => [p, get(i)])));
    };
    sb.storage.from("progress-photos").createSignedUrls(list, SIGNED_SECONDS).then(({ data, error }) => {
      if (error) console.error("[PDF] fotos", error);
      apply((i) => data?.[i]?.signedUrl || null);
    }, (e) => { console.error("[PDF] fotos", e); apply(() => null); });
    return () => { alive = false; };
  }, [paths]);

  if (state === "loading") return <p className="text-sm text-muted">Preparando el informe…</p>;
  if (state === "error") return <p className="text-sm text-danger">No se pudo cargar el informe. Recarga la página.</p>;

  const list = rows.filter((m) => inRange(m.measured_at));
  const cols = usedFields(list);
  const dated = list.filter((m) => cols.some((f) => m[f.key] != null)); // las que solo llevan nota van en Notas
  const weight = seriesOf(list, "weight_kg");
  const notes = list.filter((m) => m.note?.trim());
  const tables = Array.from({ length: Math.ceil(dated.length / PER_TABLE) }, (_, i) => dated.slice(i * PER_TABLE, (i + 1) * PER_TABLE));
  const failed = (p: Photo) => urls[p.storage_path] === null || settled[p.storage_path] === "failed";
  const pending = groups.some((g) => g.photos.some((p) => !failed(p) && !settled[p.storage_path]));
  const days = [...list.map((m) => m.measured_at), ...groups.flatMap((g) => g.photos.map((p) => p.taken_at))].map((d) => d.slice(0, 10)).sort();
  const start = from || days[0], end = to || days[days.length - 1];
  const settle = (p: Photo, how: "ok" | "failed") => setSettled((s) => ({ ...s, [p.storage_path]: how }));

  return (
    <PrintPage back={back} title="Evolución" fileName={["Evolución", name, localDay()].filter(Boolean).join(" - ")}
      waiting={!days.length ? "No hay datos en esas fechas" : pending ? "Cargando fotos…" : null}
      options={
        <>
          <div className="flex flex-wrap gap-1" role="group" aria-label="Rango rápido">
            {RANGES.map((r) => {
              const now = new Date();
              const day = r.months ? localDay(new Date(now.getFullYear(), now.getMonth() - r.months, now.getDate())) : "";
              const on = from === day && !to;
              return (
                <button key={r.value} aria-pressed={on} onClick={() => { setFrom(day); setTo(""); }}
                  className={`${chip(on)} ${on ? "" : "bg-raised"}`}>{r.label}</button>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {([["Desde", from, setFrom], ["Hasta", to, setTo]] as const).map(([label, value, set]) => (
              <label key={label} className="block min-w-0 text-xs text-muted">
                {label}
                <input type="date" value={value} onChange={(e) => set(e.target.value)} className="field mt-1 bg-raised text-ink" />
              </label>
            ))}
          </div>
          {photos.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Fotos">
                {([[false, "Primera y última"], [true, "Todas las fotos"]] as const).map(([v, label]) => (
                  <button key={label} role="radio" aria-checked={all === v} onClick={() => setAll(v)}
                    className={`${chip(all === v)} ${all === v ? "" : "bg-raised"}`}>{label}</button>
                ))}
              </div>
              <p className="text-xs text-muted">
                {clientId ? "Solo salen las fotos que ha compartido contigo." : "Salen todas tus fotos, también las que no compartes con tu entrenadora. Tenlo en cuenta si envías el PDF."}
              </p>
            </div>
          )}
        </>
      }>
      <SheetHeader kind="Informe de evolución" title={name || "Clienta"}
        lines={[start && end ? `Del ${fmtLongDate(start)} al ${fmtLongDate(end)}` : null, `Generado el ${fmtLongDate(localDay())}`]} />

      {!days.length && <p className="mt-6 text-muted">No hay mediciones ni fotos en esas fechas.</p>}

      {cols.length > 0 && (
        <section className="mt-6">
          <SheetTitle>Primera y última medición</SheetTitle>
          <table className="mt-1 w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-ink">
                <th className="py-1 pr-3">Medida</th>
                <th className="py-1 pr-3">Primera</th>
                <th className="py-1 pr-3">Última</th>
                <th className="py-1 text-right">Diferencia</th>
              </tr>
            </thead>
            <tbody>
              {cols.map((f) => {
                const s = seriesOf(list, f.key); // cada medida, entre las veces que se tomó
                const a = s[0], b = s[s.length - 1];
                const cell = (p: Point) => <>{fmtNum(p.value)} {f.unit} <span className="text-muted">({fmtShortDate(p.date)})</span></>;
                return (
                  <tr key={f.key} className="break-inside-avoid border-b border-line">
                    <td className="py-1 pr-3 font-bold">{shortLabel(f)}</td>
                    <td className="py-1 pr-3">{cell(a)}</td>
                    <td className="py-1 pr-3">{s.length > 1 ? cell(b) : "—"}</td>
                    <td className="py-1 text-right font-bold">{s.length > 1 ? `${fmtDelta(b.value - a.value)} ${f.unit}` : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      {weight.length > 1 && (
        <section className="mt-6 break-inside-avoid">
          <SheetTitle>Peso (kg)</SheetTitle>
          <WeightChart points={weight} />
        </section>
      )}

      {dated.length > 0 && (
        <section className="mt-6">
          <SheetTitle>Todas las mediciones</SheetTitle>
          {tables.map((t) => (
            <table key={t[0].id} className="mb-5 mt-1 w-full table-fixed break-inside-avoid border-collapse text-right">
              <thead>
                <tr className="border-b border-ink">
                  <th className="py-1 text-left">Medida</th>
                  {Array.from({ length: PER_TABLE }, (_, i) => <th key={i} className="py-1">{t[i] && fmtShortDate(t[i].measured_at)}</th>)}
                </tr>
              </thead>
              <tbody>
                {usedFields(t).map((f) => (
                  <tr key={f.key} className="border-b border-line">
                    <td className="py-1 text-left">{shortLabel(f)}</td>
                    {Array.from({ length: PER_TABLE }, (_, i) => (
                      <td key={i} className="py-1 tabular-nums">{t[i] && (t[i][f.key] != null ? fmtNum(Number(t[i][f.key])) : "—")}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
          <p className="text-muted">Peso en kg; el resto, en cm.</p>
        </section>
      )}

      {notes.length > 0 && (
        <section className="mt-6">
          <SheetTitle>Notas</SheetTitle>
          <ul className="mt-2 space-y-1">
            {notes.map((m) => <li key={m.id} className="break-inside-avoid"><b>{fmtLongDate(m.measured_at)}</b> · {m.note}</li>)}
          </ul>
        </section>
      )}

      {groups.length > 0 && (
        <section className="mt-10 break-before-page print:mt-0">
          <SheetTitle>Fotos</SheetTitle>
          {groups.map((g) => (
            <div key={g.label} className="mt-4">
              <h3 className="break-after-avoid font-bold text-accent">{g.label}</h3>
              <div className="mt-1 grid grid-cols-2 gap-4">
                {g.photos.map((p) => (
                  <figure key={p.id} className="break-inside-avoid">
                    {failed(p) ? (
                      <div className="flex h-[100mm] items-center justify-center border border-dashed border-muted p-4 text-center text-muted">
                        No se pudo cargar esta foto.
                      </div>
                    ) : urls[p.storage_path] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={urls[p.storage_path]!} alt={`${g.label}, ${fmtLongDate(p.taken_at)}`}
                        onLoad={() => settle(p, "ok")} onError={() => settle(p, "failed")} className="h-[100mm] w-full object-contain" />
                    ) : <div className="flex h-[100mm] items-center justify-center text-muted">Cargando…</div>}
                    <figcaption className="mt-1 text-center">{fmtLongDate(p.taken_at)}</figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
    </PrintPage>
  );
}

/**
 * Gráfica de peso para papel. SVG propio en vez de TrendChart: Recharts mide el
 * hueco en pantalla y al imprimir desde el móvil saldría con otro ancho.
 */
function WeightChart({ points }: { points: Point[] }) {
  const W = 688, H = 230, L = 52, R = 14, T = 14, B = 30; // 688 px = 182 mm: el texto sale a 11 pt
  const time = points.map((p) => parseDay(p.date).getTime()), values = points.map((p) => p.value);
  const min = Math.min(...values), max = Math.max(...values), pad = Math.max((max - min) * 0.15, 0.5);
  const lo = min - pad, hi = max + pad, t0 = time[0], t1 = time[time.length - 1];
  const x = (t: number) => L + ((t - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const ticks = max - min < 0.2 ? [min] : [min, (min + max) / 2, max];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" fontSize={14.7}
      aria-label={`Peso: de ${fmtNum(values[0])} a ${fmtNum(values[values.length - 1])} kg`}>
      {ticks.map((v) => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--color-line)" strokeDasharray="3 4" />
          <text x={L - 8} y={y(v) + 5} textAnchor="end" fill="var(--color-muted)">{fmtNum(v)}</text>
        </g>
      ))}
      <polyline points={points.map((p, i) => `${x(time[i])},${y(p.value)}`).join(" ")} fill="none"
        stroke="var(--color-accent)" strokeWidth={2.5} strokeLinejoin="round" />
      {points.map((p, i) => <circle key={p.date} cx={x(time[i])} cy={y(p.value)} r={3.5} fill="var(--color-accent)" />)}
      <text x={L} y={H - 6} fill="var(--color-muted)">{fmtLongDate(points[0].date)}</text>
      <text x={W - R} y={H - 6} textAnchor="end" fill="var(--color-muted)">{fmtLongDate(points[points.length - 1].date)}</text>
    </svg>
  );
}
