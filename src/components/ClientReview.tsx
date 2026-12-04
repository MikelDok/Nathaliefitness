"use client";

// Bloque "Revisiones" de la ficha de la clienta (panel): frecuencia
// (7/14/21/28 días, con la RPC set_review_frequency), última revisión y
// próxima fecha. Reglas en lib/reviews.

import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { chip } from "@/components/ui";
import { demoReviews } from "@/lib/demo-data";
import {
  REVIEW_OPTIONS, fmtReviewDay, loadReviews, overdueLabel, setReviewFrequency, statusOf, type ReviewRow,
} from "@/lib/reviews";

export default function ClientReview({ clientId }: { clientId: string }) {
  const [row, setRow] = useState<ReviewRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const sb = getSupabase();
    (async () => {
      const rows = sb ? await loadReviews(sb, clientId) : demoReviews().filter((r) => r.client_id === clientId);
      if (rows === null) setMsg("No se pudo leer la revisión (¿falta la migración 0023?).");
      setRow(rows?.[0] ?? null);
      setLoading(false);
    })();
  }, [clientId]);

  async function change(days: number) {
    if (!row || days === row.review_every_days) return;
    setMsg(null);
    const sb = getSupabase();
    if (sb) {
      setBusy(true);
      const ok = await setReviewFrequency(sb, clientId, days);
      setBusy(false);
      if (!ok) { setMsg("No se pudo cambiar la frecuencia."); return; }
    }
    setRow({ ...row, review_every_days: days });
    setMsg(`Ahora cada ${days} días.`);
  }

  const s = row ? statusOf(row) : null;

  return (
    <section className="space-y-3">
      <p className="eyebrow flex items-center gap-1.5 border-b border-line pb-2">
        <CalendarClock size={14} strokeWidth={2} aria-hidden /> Revisiones
      </p>
      {loading ? (
        <p className="text-sm text-muted">Cargando…</p>
      ) : !row || !s ? (
        msg && <p className="text-xs text-danger">{msg}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Cada</span>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Frecuencia de revisión">
              {REVIEW_OPTIONS.map((d) => (
                <button key={d} onClick={() => change(d)} disabled={busy} role="radio"
                  aria-checked={row.review_every_days === d}
                  className={`${chip(row.review_every_days === d)} ${row.review_every_days === d ? "" : "bg-surface"} disabled:opacity-60`}>
                  {d} días
                </button>
              ))}
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted">Última revisión</dt>
              <dd className="mt-0.5">{row.last_review ? fmtReviewDay(row.last_review) : "Sin medidas aún"}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted">Próxima</dt>
              <dd className={`mt-0.5 ${s.due ? "text-accent" : ""}`}>
                {s.due ? overdueLabel(s) : fmtReviewDay(s.next)}
              </dd>
            </div>
          </dl>
          {msg && <p role="status" className="text-xs text-muted">{msg}</p>}
          <p className="text-[11px] text-muted">
            Cuenta como hecha cuando guarda una medición (peso o cualquier medida). Las fotos se le recuerdan, pero no son obligatorias.
          </p>
        </>
      )}
    </section>
  );
}
