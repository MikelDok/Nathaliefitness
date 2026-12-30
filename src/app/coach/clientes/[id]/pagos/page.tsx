"use client";

// Pagos de una clienta: su cuota y el historial (0032). La app no cobra.

import { use, useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Wallet } from "lucide-react";
import { StatusChip } from "@/components/ClientStatus";
import DeleteButton from "@/components/DeleteButton";
import PaymentForm, { Labeled } from "@/components/PaymentForm";
import { EmptyState, ICON, PageHeader } from "@/components/ui";
import {
  BILLING_SELECT, MAX_AMOUNT, METHODS, PAYMENT_SELECT, PERIODS, amountField, currentStatus, fmtDay, fmtEuro, labelOf, statusOf, sum,
  type Billing, type Method, type Payment, type Period, type Status, type StatusChange,
} from "@/lib/billing";
import { localDay } from "@/lib/dates";
import { deleteRow } from "@/lib/deleteRow";
import { parseNum } from "@/lib/numbers";
import { getSupabase } from "@/lib/supabase";
import { useConfirm } from "@/lib/useConfirm";

export default function PagosClienta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [name, setName] = useState("");
  const [billing, setBilling] = useState<Billing | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [status, setStatus] = useState<Status>("activa");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [editQuota, setEditQuota] = useState(false);
  const [form, setForm] = useState<string | null>(null); // "new" o el id del pago que se corrige
  const [msg, setMsg] = useState<string | null>(null);
  const del = useConfirm();

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) { setState("error"); return; }
    const [p, b, pay, st] = await Promise.all([
      sb.from("profiles").select("full_name").eq("id", id).maybeSingle(),
      sb.from("client_billing").select(BILLING_SELECT).eq("client_id", id).maybeSingle(),
      sb.from("payments").select(PAYMENT_SELECT).eq("client_id", id)
        .order("paid_on", { ascending: false }).order("created_at", { ascending: false }),
      sb.from("client_status_log").select("client_id,status,changed_on,created_at").eq("client_id", id),
    ]);
    setName(p.data?.full_name || "");
    const error = b.error ?? pay.error ?? st.error;
    if (error) { console.error("[Pagos]", error); setState("error"); return; }
    setBilling(b.data as Billing | null);
    setPayments(pay.data as Payment[]);
    setStatus(statusOf(currentStatus(st.data as StatusChange[]), id));
    setState("ready");
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const done = () => { setForm(null); setEditQuota(false); setMsg(null); void load(); };

  async function remove(p: Payment) {
    if (!del.confirm(p.id)) return;
    const sb = getSupabase();
    if (!sb) return;
    setMsg(await deleteRow(sb, "payments", p.id));
    void load();
  }

  const late = status === "activa" && !!billing?.next_due && billing.next_due < localDay();

  return (
    <main className="mx-auto max-w-2xl space-y-7">
      <PageHeader back={`/coach/clientes/${id}`} eyebrow="Pagos" title={name || "Clienta"} />

      {state === "loading" ? <p className="text-sm text-muted">Cargando pagos…</p> : state === "error" ? (
        <p className="rounded-xl bg-danger/15 p-3 text-xs text-danger">No se pudieron cargar los pagos (¿falta la migración 0032?).</p>
      ) : (
        <>
          {/* ---------- Cuota ---------- */}
          <section className="space-y-3">
            <div className="flex min-h-9 items-center gap-3 border-b border-line pb-2">
              <p className="eyebrow flex-1">Cuota</p>
              {status !== "activa" && <StatusChip status={status} />}
              {billing && !editQuota && <button onClick={() => setEditQuota(true)} className="chip bg-surface text-ink">Editar</button>}
            </div>
            {!billing || editQuota ? (
              <QuotaForm key={billing?.next_due ?? "nueva"} clientId={id} billing={billing} onDone={done}
                onCancel={billing ? () => setEditQuota(false) : undefined} />
            ) : (
              <>
                <p className="flex flex-wrap items-baseline gap-2">
                  <span className="figure text-[32px]">{fmtEuro(billing.amount)}</span>
                  <span className="text-sm text-muted">{labelOf(PERIODS, billing.period).toLowerCase()} · {labelOf(METHODS, billing.method)}</span>
                </p>
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted">Próxima renovación</dt>
                    <dd className={`mt-0.5 ${late ? "text-danger" : ""}`}>
                      {billing.next_due ? `${fmtDay(billing.next_due)}${late ? " · vencida" : ""}` : "Nada pendiente"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted">Desde</dt>
                    <dd className="mt-0.5">{fmtDay(billing.starts_on)}</dd>
                  </div>
                </dl>
                {billing.note && <p className="whitespace-pre-line text-sm text-muted">{billing.note}</p>}
                {status !== "activa" && <p className="text-xs text-muted">Mientras no esté activa, no genera vencimientos.</p>}
              </>
            )}
          </section>

          {/* ---------- Historial ---------- */}
          <section className="space-y-3">
            <div className="flex min-h-9 items-center gap-3 border-b border-line pb-2">
              <p className="eyebrow flex-1">
                Pagos{payments.length > 0 && ` · ${payments.length} · ${fmtEuro(sum(payments.map((p) => p.amount)))}`}
              </p>
              {form !== "new" && (
                <button onClick={() => { setForm("new"); setMsg(null); }} className="chip chip-active gap-1">
                  <Plus size={14} strokeWidth={2.25} aria-hidden /> Registrar pago
                </button>
              )}
            </div>
            {form === "new" && <PaymentForm clientId={id} billing={billing} onDone={done} onCancel={() => setForm(null)} />}
            {msg && <p role="alert" className="text-xs text-danger">{msg}</p>}
            {payments.length === 0 ? form !== "new" && <EmptyState icon={Wallet}>Aún no hay pagos registrados.</EmptyState> : (
              <ul className="divide-y divide-line">
                {payments.map((p) => form === p.id ? (
                  <li key={p.id} className="py-3">
                    <PaymentForm clientId={id} billing={billing} payment={p} onDone={done} onCancel={() => setForm(null)} />
                  </li>
                ) : (
                  <li key={p.id} className="flex items-center gap-1 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-baseline gap-x-2">
                        <span className="figure text-lg">{fmtEuro(p.amount)}</span>
                        <span className="text-xs text-muted">{fmtDay(p.paid_on)} · {labelOf(METHODS, p.method)}</span>
                      </p>
                      {p.covers_from && p.covers_to && (
                        <p className="mt-0.5 text-xs text-muted">Cubre del {fmtDay(p.covers_from)} al {fmtDay(p.covers_to)}</p>
                      )}
                      {p.note && <p className="mt-0.5 break-words text-xs">{p.note}</p>}
                    </div>
                    <button onClick={() => { setForm(p.id); setMsg(null); }} aria-label={`Corregir pago del ${fmtDay(p.paid_on)}`} title="Corregir"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink">
                      <Pencil {...ICON} />
                    </button>
                    <DeleteButton armed={del.pending === p.id} onClick={() => remove(p)} label={`Borrar pago del ${fmtDay(p.paid_on)}`} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </main>
  );
}

function QuotaForm({ clientId, billing, onDone, onCancel }: {
  clientId: string; billing: Billing | null; onDone: () => void; onCancel?: () => void;
}) {
  const [amount, setAmount] = useState(billing ? amountField(billing.amount) : "");
  const [period, setPeriod] = useState<Period>(billing?.period ?? "mensual");
  const [startsOn, setStartsOn] = useState(billing?.starts_on ?? localDay());
  const [nextDue, setNextDue] = useState(billing ? billing.next_due ?? "" : localDay());
  const [method, setMethod] = useState<Method>(billing?.method ?? "bizum");
  const [note, setNote] = useState(billing?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function changeStart(day: string) {
    // cuota nueva: el primer pago vence el día que empieza, salvo que lo haya cambiado
    if (!billing && nextDue === startsOn) setNextDue(day);
    setStartsOn(day);
  }

  async function save() {
    setErr(null);
    const n = parseNum(amount, 2);
    if (n == null || Number.isNaN(n) || n > MAX_AMOUNT) { setErr("Revisa el importe, p. ej. 59,90."); return; }
    if (!startsOn) { setErr("Pon la fecha de inicio."); return; }
    if (!nextDue && period !== "puntual") { setErr("Pon la próxima renovación."); return; }
    const sb = getSupabase();
    if (!sb) return;
    setBusy(true);
    const { error } = await sb.from("client_billing").upsert({
      client_id: clientId, amount: n, period, starts_on: startsOn, next_due: nextDue || null, method,
      note: note.trim() || null, updated_at: new Date().toISOString(),
    }, { onConflict: "client_id" });
    setBusy(false);
    if (error) { console.error("[Pagos]", error); setErr("No se pudo guardar la cuota. Inténtalo de nuevo."); return; }
    onDone();
  }

  return (
    <div className="card space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Labeled label="Importe (€)">
          <input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className="field bg-raised" />
        </Labeled>
        <Labeled label="Periodicidad">
          <select value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="field bg-raised">
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </Labeled>
        <Labeled label="Fecha de inicio">
          <input type="date" value={startsOn} onChange={(e) => changeStart(e.target.value)} className="field bg-raised" />
        </Labeled>
        <Labeled label={period === "puntual" ? "Vence el (vacío: pagada)" : "Próxima renovación"}>
          <input type="date" value={nextDue} onChange={(e) => setNextDue(e.target.value)} className="field bg-raised" />
        </Labeled>
      </div>
      <Labeled label="Método habitual">
        <select value={method} onChange={(e) => setMethod(e.target.value as Method)} className="field bg-raised">
          {METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </select>
      </Labeled>
      <Labeled label="Nota (opcional)">
        <input value={note} onChange={(e) => setNote(e.target.value)} className="field bg-raised" />
      </Labeled>
      <p className="text-[11px] text-muted">La próxima renovación se mueve sola al registrar un pago. Aquí la puedes corregir.</p>
      {err && <p role="alert" className="text-xs text-danger">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={save} disabled={busy} className="btn-primary">{busy ? "Guardando…" : "Guardar cuota"}</button>
        {onCancel && <button onClick={onCancel} disabled={busy} className="chip min-h-11 bg-raised text-ink">Cancelar</button>}
      </div>
    </div>
  );
}
