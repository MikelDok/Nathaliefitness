"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera, Eye, FileDown, NotebookPen, Ruler } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { EmptyState, PageHeader } from "@/components/ui";
import { requireAuth } from "@/lib/config";
import { localDay } from "@/lib/dates";
import { demo, demoMeasurements, demoLoadLogs, demoReviews } from "@/lib/demo-data";
import { ReviewLine } from "@/components/Review";
import { loadReviews, statusOf, type ReviewStatus } from "@/lib/reviews";
import TrendPanel from "@/components/progress/TrendPanel";
import MeasurePanel from "@/components/progress/MeasurePanel";
import LoadsPanel from "@/components/progress/LoadsPanel";
import { seriesOf, fmtNum, fmtDelta, type LoadLog } from "@/lib/progress";
import {
  FIELDS, MAIN_FIELDS, EXTRA_FIELDS, EXTRA_ROWS, SELECT, formatDate, shortLabel,
  type Measurement,
} from "@/lib/measurements";

type Photo = { id: string; taken_at: string; angle: string; storage_path: string; shared_with_coach: boolean; url?: string };
const angles = [
  { value: "front", label: "Frente" },
  { value: "side", label: "Lado" },
  { value: "back", label: "Espalda" },
];

const today = () => localDay();

export default function Progreso() {
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loadLogs, setLoadLogs] = useState<LoadLog[]>([]);
  // el formulario guarda texto por medida; se precarga con la medición de hoy
  const [form, setForm] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [angle, setAngle] = useState("front");
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(requireAuth);
  const [review, setReview] = useState<ReviewStatus | null>(null);
  const formRef = useRef<HTMLElement>(null);

  const setField = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  async function load() {
    const sb = getSupabase();
    if (!sb) { setLoading(false); return; }
    const { data: u } = await sb.auth.getUser();
    const uid = u.user?.id;
    if (!uid) { setLoading(false); return; }

    const [{ data: ms }, { data: ph }, { data: logs }, reviews] = await Promise.all([
      sb.from("measurements").select(SELECT)
        .eq("client_id", uid).order("measured_at"),
      sb.from("progress_photos").select("id,taken_at,angle,storage_path,shared_with_coach")
        .eq("client_id", uid).order("taken_at", { ascending: false }).limit(6),
      sb.from("exercise_logs")
        .select("performed_at, sets, program_exercises(exercises(name))")
        .eq("client_id", uid),
      loadReviews(sb, uid),
    ]);
    setReview(reviews?.[0] ? statusOf(reviews[0]) : null);

    const rows = (ms as unknown as Measurement[]) || [];
    setMeasurements(rows);

    // Precarga: si ya hay medición de hoy, el formulario muestra lo guardado.
    // Así dejar un campo vacío significa borrarlo, y no se pierde lo anterior
    // al volver a guardar para añadir una medida suelta.
    const mine = rows.find((m) => m.measured_at === today());
    const filled: Record<string, string> = {};
    if (mine) FIELDS.forEach((f) => { if (mine[f.key] != null) filled[f.key] = String(mine[f.key]); });
    setForm(filled);
    setNote(mine?.note ?? "");

    // URLs firmadas para el bucket privado
    const list = (ph as Photo[]) || [];
    if (list.length) {
      const { data: signed } = await sb.storage
        .from("progress-photos")
        .createSignedUrls(list.map((p) => p.storage_path), 3600);
      list.forEach((p, i) => { p.url = signed?.[i]?.signedUrl ?? undefined; });
    }
    setPhotos(list);

    // Cargas por ejercicio (gráfica y marcas personales)
    type LogRow = {
      performed_at: string; sets: { reps: number; kg: number }[] | null;
      program_exercises: { exercises: { name: string } | null } | null;
    };
    setLoadLogs(((logs as unknown as LogRow[]) || []).map((l) => ({
      performed_at: l.performed_at, sets: l.sets, name: l.program_exercises?.exercises?.name ?? null,
    })));
    setLoading(false);
  }

  useEffect(() => { if (requireAuth) load(); /* eslint-disable-next-line */ }, []);

  // Desde el aviso de Inicio (/progreso#medicion): al terminar de cargar,
  // baja al formulario y pone el foco en el peso.
  useEffect(() => {
    if (loading || window.location.hash !== "#medicion" || !formRef.current) return;
    formRef.current.scrollIntoView({ block: "start" });
    formRef.current.querySelector("input")?.focus({ preventScroll: true });
  }, [loading]);

  async function saveMeasurement() {
    setMsg(null);
    const num = (k: string) => {
      const raw = (form[k] || "").replace(",", ".").trim();
      if (!raw) return null;
      const n = parseFloat(raw);
      return Number.isFinite(n) && n > 0 ? n : null;
    };
    // las de legado no se tocan desde aquí: si tuvieran dato, se conserva
    const values = Object.fromEntries(
      FIELDS.filter((f) => !f.legacy).map((f) => [f.key, num(f.key)])
    );
    const anyValue = Object.values(values).some((v) => v != null);
    if (!anyValue && !note.trim()) { setMsg("Escribe al menos una medida o una nota."); return; }
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    const { data: u } = await sb.auth.getUser();
    const { error } = await sb.from("measurements").upsert({
      client_id: u.user!.id,
      measured_at: today(),
      ...values,
      note: note.trim() || null,
    }, { onConflict: "client_id,measured_at" });
    setBusy(false);
    if (error) { setMsg("No se pudo guardar la medición."); return; }
    setMsg("Medición de hoy guardada.");
    load();
  }

  async function uploadPhoto() {
    setPhotoMsg(null);
    if (!file) { setPhotoMsg("Elige primero una foto."); return; }
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    const { data: u } = await sb.auth.getUser();
    const uid = u.user!.id;
    const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
    const path = `${uid}/${Date.now()}-${angle}.${ext}`;
    const { error: upErr } = await sb.storage.from("progress-photos").upload(path, file);
    if (upErr) { setBusy(false); setPhotoMsg("No se pudo subir la foto."); return; }
    const { error: rowErr } = await sb.from("progress_photos").insert({
      client_id: uid,
      taken_at: today(),
      angle,
      storage_path: path,
      shared_with_coach: share,
    });
    setBusy(false);
    if (rowErr) { setPhotoMsg("Foto subida, pero no se pudo registrar. Reintenta."); return; }
    setFile(null); setShare(false);
    load();
  }

  // ---------- Demo ----------
  if (!requireAuth) {
    const p = demo.progress;
    const dm = demoMeasurements();
    return (
      <main className="space-y-7">
        <div className="space-y-2">
          <PageHeader eyebrow="Mi recorrido" title="Progreso" />
          <ReviewLine status={statusOf(demoReviews()[0])} />
        </div>
        <section className="card">
          <div className="flex items-baseline justify-between">
            <p className="eyebrow">Peso</p>
            <span className="figure rounded-full bg-raised px-2.5 py-1 text-sm">{fmtDelta(p.weightNow - p.weightStart)} kg</span>
          </div>
          <div className="mt-3 flex items-baseline gap-2">
            <span className="figure text-[40px]">{fmtNum(p.weightNow)}</span>
            <span className="text-sm text-muted">kg · desde {fmtNum(p.weightStart)} kg</span>
          </div>
          <TrendPanel points={seriesOf(dm, "weight_kg")} name="Peso" unit="kg" emptyText="" />
        </section>
        <section className="card">
          <p className="eyebrow">Medidas</p>
          <MeasurePanel measurements={dm} />
        </section>
        <section className="card">
          <p className="eyebrow">Cargas por ejercicio</p>
          <LoadsPanel logs={demoLoadLogs()} />
        </section>
      </main>
    );
  }

  // ---------- Real ----------
  if (loading) return <main><p className="text-sm text-muted">Cargando tu progreso…</p></main>;

  const weights = measurements.filter((m) => m.weight_kg != null);
  const first = weights[0]?.weight_kg ?? null;
  const last = weights[weights.length - 1]?.weight_kg ?? null;
  const diff = first != null && last != null ? (last - first) : null;
  const extrasFilled = EXTRA_FIELDS.filter((f) => (form[f.key] || "").trim()).length;
  const history = [...measurements].reverse().slice(0, 10);

  return (
    <main className="space-y-7">
      <div className="space-y-2">
        <PageHeader eyebrow="Mi recorrido" title="Progreso" right={(measurements.length > 0 || photos.length > 0) && (
          <Link href="/progreso/pdf" aria-label="Descargar PDF de mi evolución" className="chip shrink-0 gap-1.5 bg-surface text-ink">
            <FileDown size={16} strokeWidth={1.75} aria-hidden /> PDF
          </Link>
        )} />
        <ReviewLine status={review} />
      </div>

      <section id="medicion" ref={formRef} className="card scroll-mt-[calc(env(safe-area-inset-top)+1rem)]">
        <div className="flex items-baseline justify-between">
          <p className="eyebrow">Peso</p>
          {diff != null && diff !== 0 && (
            <span className="figure rounded-full bg-raised px-2.5 py-1 text-sm">
              {fmtDelta(diff)} kg
            </span>
          )}
        </div>
        {last != null ? (
          <>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="figure text-[40px]">{fmtNum(last)}</span>
              <span className="text-sm text-muted">kg{first != null && first !== last ? ` · desde ${fmtNum(first)} kg` : ""}</span>
            </div>
            <TrendPanel points={seriesOf(measurements, "weight_kg")} name="Peso" unit="kg" emptyText="" />
          </>
        ) : (
          <p className="mt-2 text-sm text-muted">Registra tu primer peso abajo para empezar la gráfica.</p>
        )}

        <div className="mt-4 space-y-2">
          <div className="flex gap-2">
            {MAIN_FIELDS.map((f) => (
              <input key={f.key} value={form[f.key] || ""} onChange={(e) => setField(f.key, e.target.value)}
                type="text" inputMode="decimal" placeholder={`${f.label} (${f.unit})`}
                aria-label={`${f.label} en ${f.unit === "kg" ? "kilogramos" : "centímetros"}`}
                className="field figure min-w-0 flex-1 bg-raised py-2.5 text-center text-base" />
            ))}
          </div>

          <input value={note} onChange={(e) => setNote(e.target.value)}
            placeholder="Nota (opcional): en ayunas, semana de regla…"
            aria-label="Nota de la medición"
            className="field bg-raised" />

          <details className="rounded-xl bg-raised">
            <summary className="cursor-pointer px-4 py-3 text-sm text-muted">
              Más medidas (opcional)
              {extrasFilled > 0 && ` · ${extrasFilled} rellena${extrasFilled > 1 ? "s" : ""}`}
            </summary>
            {/* una fila por medida; las parejas, izquierdo | derecho en la misma fila */}
            <div className="space-y-2 border-t border-line p-3">
              {EXTRA_ROWS.map((row) => (
                <div key={row.label} className="flex items-center gap-2">
                  <span className="eyebrow w-16 shrink-0 text-[10px]">{row.label}</span>
                  {row.fields.map((f) => (
                    <input key={f.key} value={form[f.key] || ""} onChange={(e) => setField(f.key, e.target.value)}
                      type="text" inputMode="decimal"
                      placeholder={f.side ? `${f.side} (${f.unit})` : f.unit}
                      aria-label={`${f.label} en centímetros`}
                      className="field figure min-w-0 flex-1 px-2 py-2 text-center text-base" />
                  ))}
                </div>
              ))}
            </div>
          </details>

          <button onClick={saveMeasurement} disabled={busy} className="btn-primary w-full">
            {busy ? "Guardando…" : "Guardar medición"}
          </button>
          {msg && <p className="text-xs text-muted">{msg}</p>}
          <p className="text-[11px] text-muted">
            Una medición por día; si guardas otra vez hoy, se actualiza con lo que veas aquí.
          </p>
        </div>
      </section>

      <section className="card">
        <p className="eyebrow">Medidas</p>
        <MeasurePanel measurements={measurements} />
      </section>

      <section>
        <p className="eyebrow border-b border-line pb-2">Historial</p>
        {history.length === 0 ? (
          <EmptyState icon={Ruler}>Aquí aparecerá cada medición que guardes.</EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {history.map((m) => {
              const vals = FIELDS.filter((f) => m[f.key] != null);
              return (
                <li key={m.id} className="py-3">
                  <p className="text-sm font-medium">{formatDate(m.measured_at)}</p>
                  {vals.length > 0 && (
                    <p className="mt-0.5 text-xs text-muted">
                      {vals.map((f) => `${shortLabel(f)} ${fmtNum(m[f.key]!)} ${f.unit}`).join(" · ")}
                    </p>
                  )}
                  {m.note && (
                    <p className="mt-1 flex items-start gap-1.5 text-xs">
                      <NotebookPen size={14} strokeWidth={1.75} aria-hidden className="mt-px shrink-0 text-muted" />
                      {m.note}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {measurements.length > history.length && (
          <p className="mt-3 text-[11px] text-muted">
            Mostrando las {history.length} últimas de {measurements.length}.
          </p>
        )}
      </section>

      <section className="card">
        <p className="eyebrow">Fotos de evolución</p>
        {photos.length === 0 ? (
          <EmptyState icon={Camera}>Sube tu primera foto: será tu punto de partida.</EmptyState>
        ) : (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {photos.map((p) => (
              <figure key={p.id} className="overflow-hidden rounded-xl bg-raised">
                {p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt={`Foto ${p.angle} del ${p.taken_at}`} className="aspect-[3/4] w-full object-cover" />
                ) : (
                  <div className="flex aspect-[3/4] items-center justify-center bg-raised text-xs text-muted">…</div>
                )}
                <figcaption className="px-1.5 py-1 text-center text-[10px] text-muted">
                  <span className="inline-flex items-center gap-1">
                    {formatDate(p.taken_at)}
                    {p.shared_with_coach && <Eye size={12} strokeWidth={1.75} aria-label="Compartida" />}
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>
        )}
        <div className="mt-4 space-y-2">
          <div className="flex gap-2">
            <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] || null)}
              aria-label="Elegir foto"
              className="field min-w-0 flex-1 bg-raised px-3 py-2 text-xs text-muted file:mr-2 file:rounded-full file:border-0 file:bg-surface file:px-3 file:py-1.5 file:text-xs file:text-ink" />
            <select value={angle} onChange={(e) => setAngle(e.target.value)} aria-label="Ángulo"
              className="field w-auto bg-raised px-3 py-2 text-xs">
              {angles.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </div>
          <label className="flex items-start gap-2 text-xs text-muted">
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)}
              className="mt-0.5 accent-[var(--color-accent)]" />
            Compartir esta foto con mi entrenadora para que vea mi progreso.
          </label>
          {photoMsg && <p className="text-xs text-danger">{photoMsg}</p>}
          <button onClick={uploadPhoto} disabled={busy} className="btn-primary w-full">
            {busy ? "Subiendo…" : "Subir foto"}
          </button>
          <p className="text-[11px] text-muted">
            Tus fotos son privadas: tu entrenadora solo ve las que marques compartir.
          </p>
        </div>
      </section>

      <section className="card">
        <p className="eyebrow">Cargas por ejercicio</p>
        <LoadsPanel logs={loadLogs} />
      </section>
    </main>
  );
}
