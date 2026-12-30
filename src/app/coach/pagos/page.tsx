"use client";

// Pagos de todas las clientas: cifras del mes, vencimientos e ingresos (0032).

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { DueList } from "@/components/DuePayments";
import { PageHeader } from "@/components/ui";
import {
  METHODS, STATUSES, byClient, dueGroups, fmtEuro, fmtMonth, labelOf, lastMonths, loadBilling, loadPayments, monthFigures, statusOf, sum,
  type Payment,
} from "@/lib/billing";
import { localDay } from "@/lib/dates";
import { getSupabase } from "@/lib/supabase";

type Data = NonNullable<Awaited<ReturnType<typeof loadBilling>>> & { payments: Payment[] };

export default function Pagos() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [today, setToday] = useState(() => localDay());
  const [month, setMonth] = useState(() => localDay().slice(0, 7));
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) { setFailed(true); return; }
    const day = localDay();
    const [b, payments] = await Promise.all([loadBilling(sb), loadPayments(sb, `${lastMonths(day).at(-1)}-01`)]);
    setFailed(!b || !payments);
    if (b && payments) { setData({ ...b, payments }); setToday(day); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const error = failed && (
    <p className="rounded-xl bg-danger/15 p-3 text-xs text-danger">No se pudieron cargar los pagos (¿falta la migración 0032?).</p>
  );
  if (!data) {
    return (
      <main className="space-y-8">
        <PageHeader eyebrow="Panel" title="Pagos" />
        {error || <p className="text-sm text-muted">Cargando…</p>}
      </main>
    );
  }

  const { clients, billing, status, payments } = data;
  const figures = monthFigures(clients, billing, status, payments, today);
  const due = dueGroups(clients, billing, status, today);
  const months = lastMonths(today).map((m) => {
    const list = payments.filter((p) => p.paid_on.startsWith(m));
    return { month: m, count: list.length, total: sum(list.map((p) => p.amount)) };
  });
  const detail = byClient(payments, clients, month);
  const groups = [
    { title: "Vencidas", rows: due.overdue, tone: "text-danger", empty: "Ninguna cuota vencida." },
    { title: "Próximos 7 días", rows: due.soon, tone: "", empty: "Nada en los próximos 7 días." },
    { title: "Resto del mes", rows: due.month, tone: "", empty: "Nada más este mes." },
  ];

  /** .xlsx con tres hojas: total por mes, clientas por mes y todos los pagos. */
  async function exportExcel() {
    setExporting(true);
    try {
      const XLSX = await import("xlsx"); // solo se descarga al exportar
      const wb = XLSX.utils.book_new();
      const add = (name: string, rows: Record<string, string | number>[], euros: string[], widths: number[]) => {
        const ws = XLSX.utils.json_to_sheet(rows);
        const head = Object.keys(rows[0] ?? {});
        // importes como número con dos decimales
        head.forEach((h, c) => {
          if (!euros.includes(h)) return;
          rows.forEach((_, r) => { const cell = ws[XLSX.utils.encode_cell({ r: r + 1, c })]; if (cell) cell.z = "#,##0.00"; });
        });
        ws["!cols"] = head.map((h, i) => ({ wch: widths[i] ?? Math.max(12, h.length + 2) }));
        XLSX.utils.book_append_sheet(wb, ws, name);
      };
      const names = new Map(clients.map((c) => [c.id, c.full_name]));
      const old = [...months].reverse();
      add("Ingresos por mes", [
        ...old.map((m) => ({ Mes: fmtMonth(m.month), "Nº de pagos": m.count, "Total (€)": m.total })),
        { Mes: "Total", "Nº de pagos": payments.length, "Total (€)": sum(payments.map((p) => p.amount)) },
      ], ["Total (€)"], [20]);
      const labels = old.map((m) => fmtMonth(m.month));
      add("Por clienta", clients.filter((c) => payments.some((p) => p.client_id === c.id)).map((c) => {
        const mine = payments.filter((p) => p.client_id === c.id);
        return {
          Clienta: c.full_name,
          ...Object.fromEntries(old.map((m, i) => [labels[i], sum(mine.filter((p) => p.paid_on.startsWith(m.month)).map((p) => p.amount))])),
          "Total (€)": sum(mine.map((p) => p.amount)),
        };
      }), [...labels, "Total (€)"], [28]);
      add("Pagos", payments.map((p) => ({
        Fecha: p.paid_on, Clienta: names.get(p.client_id) ?? "", "Importe (€)": p.amount, "Método": labelOf(METHODS, p.method),
        "Cubre desde": p.covers_from ?? "", "Cubre hasta": p.covers_to ?? "", Nota: p.note ?? "",
      })), ["Importe (€)"], [12, 28, 14, 16, 14, 14, 40]);
      XLSX.writeFile(wb, `ingresos-${today}.xlsx`);
    } finally { setExporting(false); }
  }

  return (
    <main className="space-y-8">
      <PageHeader eyebrow="Panel" title="Pagos" />
      {error}

      {/* ---------- Cifras del mes ---------- */}
      <dl className="grid grid-cols-1 gap-5 border-y border-line py-5 sm:grid-cols-3">
        {[
          { label: "Cobrado este mes", value: figures.collected, hint: "Pagos con fecha de este mes", tone: "text-accent" },
          { label: "Previsto este mes", value: figures.expected, hint: "Renovaciones del mes, pagadas o no", tone: "" },
          { label: "Vencido sin pagar", value: figures.overdue, hint: "Todas las cuotas atrasadas", tone: figures.overdue ? "text-danger" : "" },
        ].map((f) => (
          <div key={f.label}>
            <dt className="eyebrow">{f.label}</dt>
            <dd className={`figure mt-2 text-[32px] ${f.tone}`}>{fmtEuro(f.value)}</dd>
            <dd className="mt-1 text-[11px] text-muted">{f.hint}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* ---------- Vencimientos ---------- */}
        <div className="min-w-0 space-y-8">
          {groups.map((g) => (
            <section key={g.title}>
              <p className={`eyebrow border-b border-line pb-2 ${g.rows.length ? g.tone : ""}`}>
                {g.title}{g.rows.length > 0 && ` · ${g.rows.length}`}
              </p>
              {g.rows.length ? <DueList rows={g.rows} onPaid={load} /> : <p className="py-3 text-sm text-muted">{g.empty}</p>}
            </section>
          ))}
          <section>
            <p className="eyebrow border-b border-line pb-2">Clientas por estado</p>
            <dl className="grid grid-cols-3 gap-3 pt-3">
              {STATUSES.map((s) => (
                <div key={s.value}>
                  <dt className="text-xs text-muted">{s.plural}</dt>
                  <dd className="figure mt-1 text-[28px]">{clients.filter((c) => statusOf(status, c.id) === s.value).length}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>

        {/* ---------- Ingresos ---------- */}
        <div className="min-w-0 space-y-8">
          <section>
            <div className="flex min-h-9 items-center justify-between gap-3 border-b border-line pb-2">
              <p className="eyebrow">Ingresos · 12 meses</p>
              {payments.length > 0 && (
                <button onClick={exportExcel} disabled={exporting} className="chip gap-1.5 bg-surface text-ink disabled:opacity-60">
                  <FileSpreadsheet size={16} strokeWidth={1.75} aria-hidden /> {exporting ? "Generando…" : "Excel"}
                </button>
              )}
            </div>
            <table className="w-full text-sm">
              <thead className="sr-only"><tr><th>Mes</th><th>Pagos</th><th>Total</th></tr></thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.month} className={`border-b border-line ${m.month === month ? "bg-surface" : ""}`}>
                    <td className="p-0">
                      <button onClick={() => setMonth(m.month)} aria-pressed={m.month === month}
                        className={`w-full px-2 py-2.5 text-left first-letter:uppercase ${m.month === month ? "font-bold" : ""}`}>
                        {fmtMonth(m.month)}
                      </button>
                    </td>
                    <td className="px-2 text-right text-xs text-muted">{m.count > 0 && `${m.count} pago${m.count > 1 ? "s" : ""}`}</td>
                    <td className={`figure whitespace-nowrap px-2 text-right text-base ${m.total ? "" : "text-muted"}`}>{fmtEuro(m.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="px-2 py-2.5 font-bold" colSpan={2}>Total</td>
                  <td className="figure whitespace-nowrap px-2 text-right text-base text-accent">{fmtEuro(sum(months.map((m) => m.total)))}</td>
                </tr>
              </tfoot>
            </table>
          </section>

          <section aria-live="polite">
            <p className="eyebrow border-b border-line pb-2">Por clienta · {fmtMonth(month)}</p>
            {detail.length === 0 ? <p className="py-3 text-sm text-muted">Sin pagos ese mes.</p> : (
              <ul className="divide-y divide-line">
                {detail.map((r) => (
                  <li key={r.client.id}>
                    <Link href={`/coach/clientes/${r.client.id}/pagos`} className="flex items-baseline justify-between gap-3 py-3">
                      <span className="min-w-0 truncate text-sm font-medium">
                        {r.client.full_name}{r.count > 1 && <span className="text-xs text-muted"> · {r.count} pagos</span>}
                      </span>
                      <span className="figure shrink-0 text-base">{fmtEuro(r.total)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
