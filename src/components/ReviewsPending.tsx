"use client";

// Bloque "Revisiones pendientes" del Resumen del panel: clientas a las que
// les toca hoy o van con retraso, de más retraso a menos. Si no hay
// ninguna (o falta la 0023), no se pinta nada. Reglas en lib/reviews.

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { getSupabase } from "@/lib/supabase";
import { demoReviews } from "@/lib/demo-data";
import { loadReviews, overdueLabel, statusOf, type ReviewRow, type ReviewStatus } from "@/lib/reviews";

/** `skip`: clientas que no están activas (pausadas o finalizadas). */
export default function ReviewsPending({ skip }: { skip: (clientId: string) => boolean }) {
  const [all, setRows] = useState<{ r: ReviewRow; s: ReviewStatus }[]>([]);

  useEffect(() => {
    const sb = getSupabase();
    (async () => {
      const list = sb ? await loadReviews(sb) : demoReviews();
      setRows((list || [])
        .map((r) => ({ r, s: statusOf(r) }))
        .filter((x) => x.s.due)
        .sort((a, b) => b.s.overdue - a.s.overdue || a.r.full_name.localeCompare(b.r.full_name, "es")));
    })();
  }, []);

  const rows = all.filter(({ r }) => !skip(r.client_id));
  if (rows.length === 0) return null;
  return (
    <section>
      <p className="eyebrow flex items-center gap-1.5 border-b border-line pb-2 text-accent">
        <CalendarClock size={14} strokeWidth={2} aria-hidden /> Revisiones pendientes
      </p>
      <ul className="divide-y divide-line">
        {rows.map(({ r, s }) => (
          <li key={r.client_id}>
            <Link href={`/coach/clientes/${r.client_id}`} className="flex items-center justify-between gap-3 py-3">
              <span className="truncate text-sm font-medium">{r.full_name}</span>
              <span className={`shrink-0 text-xs ${s.overdue > 0 ? "text-accent" : "text-muted"}`}>{overdueLabel(s)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
