// Cuotas, pagos y estado de las clientas (0032). Solo panel de la coach: la
// app no cobra, solo registra. Fechas en días locales "YYYY-MM-DD", que se
// comparan como texto. Prueba: node scripts/probar-pagos.mjs

import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, localDay, parseLocalDay } from "@/lib/dates";

export type Period = "mensual" | "trimestral" | "semestral" | "anual" | "puntual";
export type Method = "bizum" | "transferencia" | "efectivo" | "otro";
export type Status = "activa" | "pausada" | "finalizada";

export type Billing = {
  client_id: string; amount: number; period: Period; starts_on: string; next_due: string | null;
  method: Method; note: string | null;
};
export type Payment = {
  id: string; client_id: string; paid_on: string; amount: number; method: Method;
  covers_from: string | null; covers_to: string | null; note: string | null;
};
export type StatusChange = {
  id: string; client_id: string; status: Status; changed_on: string; reason: string | null; created_at: string;
};
export type BillingClient = { id: string; full_name: string };

export const BILLING_SELECT = "client_id,amount,period,starts_on,next_due,method,note";
export const PAYMENT_SELECT = "id,client_id,paid_on,amount,method,covers_from,covers_to,note";
export const STATUS_SELECT = "id,client_id,status,changed_on,reason,created_at";

export const PERIODS: { value: Period; label: string; /** meses; 0 = una sola vez */ months: number }[] = [
  { value: "mensual", label: "Mensual", months: 1 },
  { value: "trimestral", label: "Trimestral", months: 3 },
  { value: "semestral", label: "Semestral", months: 6 },
  { value: "anual", label: "Anual", months: 12 },
  { value: "puntual", label: "Puntual", months: 0 },
];
export const METHODS: { value: Method; label: string }[] = [
  { value: "bizum", label: "Bizum" },
  { value: "transferencia", label: "Transferencia" },
  { value: "efectivo", label: "Efectivo" },
  { value: "otro", label: "Otro" },
];
export const STATUSES: { value: Status; label: string; plural: string }[] = [
  { value: "activa", label: "Activa", plural: "Activas" },
  { value: "pausada", label: "Pausada", plural: "Pausadas" },
  { value: "finalizada", label: "Finalizada", plural: "Finalizadas" },
];
export const labelOf = <T extends string>(list: { value: T; label: string }[], v: T) =>
  list.find((x) => x.value === v)?.label ?? v;

/** Tope de numeric(8,2). */
export const MAX_AMOUNT = 999999.99;

// ---------- Formato ----------

/** "1.900,00 €" */
export const fmtEuro = (n: number) =>
  `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" })} €`;
/** "3 dic 2026" */
export const fmtDay = (day: string) =>
  parseLocalDay(day).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" });
/** "2026-12" → "diciembre 2026" */
export const fmtMonth = (month: string) =>
  parseLocalDay(`${month}-01`).toLocaleDateString("es-ES", { month: "long", year: "numeric" }).replace(" de ", " ");
/** Importe de la base → texto del campo ("59,90"). */
export const amountField = (n: number) => n.toFixed(2).replace(".", ",");

/** Suma de importes sin arrastrar decimales (en céntimos). */
export const sum = (list: number[]) => list.reduce((s, n) => s + Math.round(n * 100), 0) / 100;

// ---------- Renovaciones ----------

const shift = (day: string, n: number) => localDay(addDays(parseLocalDay(day), n));
const lastOf = (y: number, m: number) => new Date(y, m + 1, 0).getDate();

/** Último día del mes de esa fecha. */
export function monthEnd(day: string): string {
  const d = parseLocalDay(day);
  return localDay(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

/**
 * Suma meses conservando el día del mes en que renueva (`anchor`): 31 ene → 28
 * feb → 31 mar. Sin ancla, a partir del 28 de febrero se quedaría en el 28.
 */
export function addMonths(day: string, n: number, anchor: number): string {
  const d = parseLocalDay(day);
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = lastOf(first.getFullYear(), first.getMonth());
  return localDay(new Date(first.getFullYear(), first.getMonth(), Math.min(anchor, last)));
}

/** Renovación siguiente a `day`; null si es puntual. */
export function nextRenewal(b: Pick<Billing, "period" | "starts_on">, day: string): string | null {
  const months = PERIODS.find((p) => p.value === b.period)?.months ?? 0;
  if (!months) return null;
  const d = parseLocalDay(day);
  const start = parseLocalDay(b.starts_on).getDate();
  // el día de inicio manda, salvo que la renovación se haya corregido a otro día
  const same = d.getDate() === Math.min(start, lastOf(d.getFullYear(), d.getMonth()));
  return addMonths(day, months, same ? start : d.getDate());
}

/** Periodo que cubre un pago que empieza en `from`: hasta el día antes de la renovación siguiente. */
export function coverage(b: Pick<Billing, "period" | "starts_on">, from: string): { from: string; to: string } | null {
  const next = nextRenewal(b, from);
  return next ? { from, to: shift(next, -1) } : null;
}

/** Fechas sin pagar hasta `until` (incluida): la próxima renovación y las siguientes si lleva varias. */
export function dueDates(b: Billing, until: string): string[] {
  const out: string[] = [];
  let day = b.next_due;
  while (day && day <= until && out.length < 120) {
    out.push(day);
    day = nextRenewal(b, day);
  }
  return out;
}

// ---------- Estado ----------

/** Del más reciente al más antiguo; el mismo día, el último apuntado. */
export const sortChanges = <T extends Pick<StatusChange, "changed_on" | "created_at">>(list: T[]): T[] =>
  [...list].sort((a, b) => b.changed_on.localeCompare(a.changed_on) || b.created_at.localeCompare(a.created_at));

/** Estado actual por clienta. Quien no salga (sin historial o sin la 0032) está activa. */
export function currentStatus(changes: Omit<StatusChange, "id" | "reason">[]): Map<string, Status> {
  const map = new Map<string, Status>();
  sortChanges(changes).forEach((c) => { if (!map.has(c.client_id)) map.set(c.client_id, c.status); });
  return map;
}
export const statusOf = (map: Map<string, Status>, id: string): Status => map.get(id) ?? "activa";

// ---------- Vencimientos ----------

export type Due = {
  client: BillingClient; billing: Billing; /** primera fecha sin pagar */ day: string;
  /** cuotas vencidas y su importe (0 si aún no ha vencido) */ late: number; lateAmount: number;
};
export type DueGroups = { overdue: Due[]; soon: Due[]; month: Due[] };

/** Vencidas, próximos 7 días y resto del mes; una fila por clienta. Solo las activas. */
export function dueGroups(clients: BillingClient[], billing: Billing[], status: Map<string, Status>, today: string): DueGroups {
  const week = shift(today, 7), end = monthEnd(today), yesterday = shift(today, -1);
  const byClient = new Map(billing.map((b) => [b.client_id, b]));
  const all = clients.flatMap((client): Due[] => {
    const b = byClient.get(client.id);
    if (!b?.next_due || statusOf(status, client.id) !== "activa") return [];
    const late = dueDates(b, yesterday).length;
    return [{ client, billing: b, day: b.next_due, late, lateAmount: sum(Array(late).fill(b.amount)) }];
  }).sort((a, b) => a.day.localeCompare(b.day) || a.client.full_name.localeCompare(b.client.full_name, "es"));
  return {
    overdue: all.filter((d) => d.day < today),
    soon: all.filter((d) => d.day >= today && d.day <= week),
    month: all.filter((d) => d.day > week && d.day <= end),
  };
}

/**
 * Cifras del mes. `expected`: todas las renovaciones que caen en el mes, las ya
 * pagadas (por lo que se pagó) y las que faltan (por la cuota, solo activas).
 */
export function monthFigures(
  clients: BillingClient[], billing: Billing[], status: Map<string, Status>, payments: Payment[], today: string,
) {
  const month = today.slice(0, 7), end = monthEnd(today);
  const mine = new Set(clients.map((c) => c.id));
  const active = billing.filter((b) => mine.has(b.client_id) && statusOf(status, b.client_id) === "activa");
  return {
    collected: sum(payments.filter((p) => p.paid_on.startsWith(month)).map((p) => p.amount)),
    expected: sum([
      ...payments.filter((p) => (p.covers_from ?? p.paid_on).startsWith(month)).map((p) => p.amount),
      ...active.flatMap((b) => dueDates(b, end).filter((d) => d.startsWith(month)).map(() => b.amount)),
    ]),
    overdue: sum(dueGroups(clients, billing, status, today).overdue.map((d) => d.lateAmount)),
  };
}

// ---------- Ingresos ----------

/** Los 12 últimos meses ("YYYY-MM"), del actual hacia atrás. */
export function lastMonths(today: string, n = 12): string[] {
  const d = parseLocalDay(today);
  return Array.from({ length: n }, (_, i) => localDay(new Date(d.getFullYear(), d.getMonth() - i, 1)).slice(0, 7));
}

/** Total por clienta de un mes, de más a menos. */
export function byClient(payments: Payment[], clients: BillingClient[], month: string) {
  const list = payments.filter((p) => p.paid_on.startsWith(month));
  return clients
    .map((client) => ({ client, payments: list.filter((p) => p.client_id === client.id) }))
    .filter((r) => r.payments.length)
    .map((r) => ({ client: r.client, count: r.payments.length, total: sum(r.payments.map((p) => p.amount)) }))
    .sort((a, b) => b.total - a.total || a.client.full_name.localeCompare(b.client.full_name, "es"));
}

// ---------- Lectura ----------

const PAGE = 1000; // tope de filas de la API

/** Pagos desde una fecha, de todas las clientas (la RLS ya limita a las suyas). null si falla. */
export async function loadPayments(sb: SupabaseClient, since: string): Promise<Payment[] | null> {
  const out: Payment[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb.from("payments").select(PAYMENT_SELECT).gte("paid_on", since)
      .order("paid_on", { ascending: false }).order("id").range(from, from + PAGE - 1);
    if (error) { console.error("[Pagos]", error); return null; }
    out.push(...(data as Payment[]));
    if (data.length < PAGE) return out;
  }
}

/** Estado actual de las clientas. Si no se puede leer (p. ej. sin la 0032), null. */
export async function loadStatus(sb: SupabaseClient): Promise<Map<string, Status> | null> {
  const { data, error } = await sb.from("client_status_log").select("client_id,status,changed_on,created_at");
  if (error) { console.error("[Estado]", error); return null; }
  return currentStatus(data as StatusChange[]);
}

/** Clientas, cuotas y estados de la coach. null si algo no se puede leer. */
export async function loadBilling(sb: SupabaseClient) {
  const { data: u } = await sb.auth.getUser();
  if (!u.user) return null;
  const [clients, billing, status] = await Promise.all([
    sb.from("profiles").select("id,full_name").eq("coach_id", u.user.id).eq("role", "client").order("full_name"),
    sb.from("client_billing").select(BILLING_SELECT),
    loadStatus(sb),
  ]);
  if (clients.error || billing.error || !status) {
    console.error("[Pagos]", clients.error ?? billing.error);
    return null;
  }
  return { clients: clients.data as BillingClient[], billing: billing.data as Billing[], status };
}
