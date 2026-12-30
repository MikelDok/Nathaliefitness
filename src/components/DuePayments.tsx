"use client";

// Vencimientos de cuotas: la lista del apartado Pagos (DueList) y el aviso del
// Resumen del panel (sin nada vencido ni a 7 días, o sin la 0032, no sale).

import { useEffect, useState } from "react";
import Link from "next/link";
import { Wallet } from "lucide-react";
import PaymentForm from "@/components/PaymentForm";
import { dueGroups, fmtDay, fmtEuro, loadBilling, type Due, type DueGroups } from "@/lib/billing";
import { localDay } from "@/lib/dates";
import { getSupabase } from "@/lib/supabase";

/** "Vencida el 3 dic 2026 · 2 cuotas", "Hoy", "18 dic 2026". */
const when = (d: Due) => d.late
  ? `Vencida el ${fmtDay(d.day)}${d.late > 1 ? ` · ${d.late} cuotas` : ""}`
  : d.day === localDay() ? "Vence hoy" : fmtDay(d.day);
const owed = (d: Due) => fmtEuro(d.late ? d.lateAmount : d.billing.amount);

/** Filas con "Registrar pago"; el formulario se abre debajo de la suya. */
export function DueList({ rows, onPaid }: { rows: Due[]; onPaid: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="divide-y divide-line">
      {rows.map((d) => (
        <li key={d.client.id} className="py-3">
          <div className="flex items-center gap-3">
            <Link href={`/coach/clientes/${d.client.id}/pagos`} className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{d.client.full_name}</span>
              <span className={`block text-xs ${d.late ? "text-danger" : "text-muted"}`}>{when(d)}</span>
            </Link>
            <span className={`figure shrink-0 text-lg ${d.late ? "text-danger" : ""}`}>{owed(d)}</span>
            {open !== d.client.id && (
              <button onClick={() => setOpen(d.client.id)} aria-label={`Registrar pago de ${d.client.full_name}`}
                className="chip shrink-0 bg-surface text-ink">
                Registrar<span className="hidden sm:inline">&nbsp;pago</span>
              </button>
            )}
          </div>
          {open === d.client.id && (
            <div className="mt-3">
              <PaymentForm clientId={d.client.id} billing={d.billing} onCancel={() => setOpen(null)}
                onDone={() => { setOpen(null); onPaid(); }} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Aviso del Resumen: vencidas y las de los próximos 7 días. */
export default function DuePayments() {
  const [groups, setGroups] = useState<DueGroups | null>(null);
  useEffect(() => {
    const sb = getSupabase();
    if (sb) void loadBilling(sb).then((b) => { if (b) setGroups(dueGroups(b.clients, b.billing, b.status, localDay())); });
  }, []);

  const rows = groups ? [...groups.overdue, ...groups.soon] : [];
  if (!rows.length) return null;
  return (
    <section>
      <p className={`eyebrow flex items-center gap-1.5 border-b border-line pb-2 ${groups!.overdue.length ? "text-danger" : "text-accent"}`}>
        <Wallet size={14} strokeWidth={2} aria-hidden /> Cuotas vencidas y próximas
      </p>
      <ul className="divide-y divide-line">
        {rows.map((d) => (
          <li key={d.client.id}>
            <Link href={`/coach/clientes/${d.client.id}/pagos`} className="flex items-center justify-between gap-3 py-3">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{d.client.full_name}</span>
                <span className={`block text-xs ${d.late ? "text-danger" : "text-muted"}`}>{when(d)}</span>
              </span>
              <span className={`figure shrink-0 text-base ${d.late ? "text-danger" : ""}`}>{owed(d)}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/coach/pagos" className="mt-2 inline-block text-xs text-accent underline">Ver pagos</Link>
    </section>
  );
}
