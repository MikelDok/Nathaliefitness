// Avisos automáticos (0034). SOLO servidor: rutas /api/push/evento y
// /api/push/diario. Los avisos no llevan datos de salud ni importes: se ven
// con el móvil bloqueado. Prueba: node scripts/probar-avisos.mjs

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PushKind } from "@/lib/pushKinds";
import type { Billing, Status } from "@/lib/billing";
import { currentStatus, dueGroups, statusOf } from "@/lib/billing";
import { isBirthday } from "@/lib/birthday";
import { reviewStatus } from "@/lib/reviews";
import { firstName, sendToUser, supabaseStore, type PushPayload, type PushStore, type Sender, type SendResult } from "@/lib/pushServer";

export type EventKind = Extract<PushKind, "dieta" | "entreno" | "respuesta" | "cita" | "checkin" | "alta">;
/** De qué tabla es el id que manda cada trigger. */
const TABLES: Record<EventKind, string> = {
  dieta: "meal_plans", entreno: "programs", respuesta: "check_ins",
  cita: "appointments", checkin: "check_ins", alta: "profiles",
};
export const isEventKind = (k: unknown): k is EventKind => typeof k === "string" && Object.hasOwn(TABLES, k);

type Person = { id: string; full_name: string | null; coach_id: string | null };
export type DailyPerson = Person & {
  created_at: string; birth_date: string | null; review_every_days: number; last_review: string | null;
};
export type DailyData = { people: DailyPerson[]; status: Map<string, Status>; billing: Billing[] };

export type EventStore = PushStore & {
  /** clienta del evento y si sigue teniendo sentido avisar; null si ya no existe */
  getEvent(kind: EventKind, id: string): Promise<{ clientId: string; live: boolean } | null>;
  /** reserva el aviso; null si ya se envió uno igual en esos minutos */
  claim(userId: string, kind: PushKind, key: string, minutes: number): Promise<string | null>;
  release(claimId: string): Promise<void>;
  /** lanza un error si algo no se puede leer: mejor no avisar que avisar a quien no toca */
  loadDaily(): Promise<DailyData>;
};

type Result = SendResult & { skipped?: string };
const NONE: SendResult = { sent: 0, removed: 0, failed: 0 };

/** Minutos en que no se repite el mismo aviso de un evento. */
export const EVENT_WINDOW = 10;
/** Los diarios: una vez al día aunque la tarea se lance dos veces. */
const DAILY_WINDOW = 20 * 60;

/** Envía respetando los interruptores y sin repetir. Si no llega a ningún móvil, se podrá reintentar. */
async function deliver(
  store: EventStore, send: Sender, userId: string, kind: PushKind, key: string, minutes: number, p: PushPayload,
): Promise<Result> {
  if (await store.isMuted(userId, kind)) return { ...NONE, skipped: "desactivado" };
  const claim = await store.claim(userId, kind, key, minutes);
  if (!claim) return { ...NONE, skipped: "repetido" };
  const r = await sendToUser(store, send, userId, p);
  if (!r.sent) await store.release(claim);
  return r;
}

// ---------- Por evento ----------

export async function notifyEvent(store: EventStore, send: Sender, kind: EventKind, id: string): Promise<Result> {
  const ev = await store.getEvent(kind, id);
  if (!ev) return { ...NONE, skipped: "no encontrado" };
  if (!ev.live) return { ...NONE, skipped: "ya no procede" }; // p. ej. se desactivó enseguida
  const client = await store.getProfile(ev.clientId);
  if (!client) return { ...NONE, skipped: "sin clienta" };
  const name = firstName(client.full_name) || "Una clienta";
  const ficha = `/coach/clientes/${client.id}`;

  if (kind === "checkin" || kind === "alta") {
    if (!client.coach_id) return { ...NONE, skipped: "sin destinataria" };
    // la clienta va en la clave: dos clientas seguidas son dos avisos
    return deliver(store, send, client.coach_id, kind, client.id, EVENT_WINDOW, kind === "checkin"
      ? { title: `${name} ha enviado su revisión`, body: "Toca para verla y responder.", tag: `checkin-${client.id}`, url: ficha }
      : { title: `Nueva clienta: ${client.full_name?.trim() || "sin nombre"}`, body: "Ya tiene su cuenta creada.", tag: `alta-${client.id}`, url: ficha });
  }

  const coach = kind === "respuesta" && client.coach_id ? await store.getProfile(client.coach_id) : null;
  const payloads: Record<Exclude<EventKind, "checkin" | "alta">, PushPayload> = {
    dieta: { title: "Tienes nueva dieta", body: "Toca para ver tu plan de comidas.", tag: "dieta", url: "/nutricion" },
    entreno: { title: "Tienes nuevo entreno", body: "Toca para ver tu programa.", tag: "entreno", url: "/entreno" },
    respuesta: { title: `${firstName(coach?.full_name) || "Tu entrenadora"} ha respondido a tu revisión`,
      body: "Toca para leer su respuesta.", tag: "respuesta", url: "/checkin" },
    cita: { title: "Tienes una cita nueva", body: "Toca para ver el día y la hora.", tag: "cita", url: "/agenda" },
  };
  return deliver(store, send, client.id, kind, "", EVENT_WINDOW, payloads[kind]);
}

// ---------- Diarios ----------

/** Día de calendario en Madrid ("YYYY-MM-DD"): el servidor va en UTC. */
export const madridDay = (d: Date): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

export type DailyNotice = { userId: string; kind: PushKind; key: string; payload: PushPayload };

/** Qué toca enviar hoy. Las pausadas y finalizadas no generan ningún aviso. */
export function dailyNotices(d: DailyData, today: string): DailyNotice[] {
  const out: DailyNotice[] = [];
  const active = d.people.filter((p) => statusOf(d.status, p.id) === "activa");
  for (const p of active) {
    const name = firstName(p.full_name);
    const r = reviewStatus(p.last_review, p.review_every_days, madridDay(new Date(p.created_at)), today);
    // el día que toca y, si no la hace, dos días después
    if (r.overdue === 0 || r.overdue === 2) {
      out.push({ userId: p.id, kind: "revision", key: today, payload: {
        title: r.first ? "Registra tus medidas iniciales" : r.overdue ? "Tu revisión sigue pendiente" : "Hoy toca revisión",
        body: "Apunta tu peso y tus medidas y, si quieres, tus fotos.", tag: "revision", url: "/progreso#medicion" } });
    }
    if (isBirthday(p.birth_date, today)) {
      out.push({ userId: p.id, kind: "cumple", key: today, payload: {
        title: `¡Feliz cumpleaños${name ? `, ${name}` : ""}!`, body: "Que pases un día estupendo.", tag: "cumple", url: "/" } });
      if (p.coach_id) {
        out.push({ userId: p.coach_id, kind: "cumple", key: `${today}:${p.id}`, payload: {
          title: `Hoy cumple años ${name || "una clienta"}`, body: "Toca para escribirle.",
          tag: `cumple-${p.id}`, url: `/coach/clientes/${p.id}/chat` } });
      }
    }
  }
  const coaches = new Set(active.flatMap((p) => (p.coach_id ? [p.coach_id] : [])));
  for (const coach of coaches) {
    const mine = active.filter((p) => p.coach_id === coach).map((p) => ({ id: p.id, full_name: p.full_name ?? "" }));
    const g = dueGroups(mine, d.billing, d.status, today);
    const late = g.overdue.length, now = g.soon.filter((x) => x.day === today).length;
    if (!late && !now) continue;
    const parts = [
      late && `${late} ${late === 1 ? "clienta con la cuota vencida" : "clientas con la cuota vencida"}`,
      now && `${now} ${now === 1 ? "cuota vence" : "cuotas vencen"} hoy`,
    ].filter(Boolean);
    out.push({ userId: coach, kind: "cuotas", key: today, payload: {
      title: "Cuotas pendientes", body: `${parts.join(" y ")}.`, tag: "cuotas", url: "/coach/pagos" } });
  }
  return out;
}

export async function runDaily(store: EventStore, send: Sender, now = new Date()) {
  const notices = dailyNotices(await store.loadDaily(), madridDay(now));
  // si falla uno, los demás salen igual
  const res = await Promise.allSettled(notices.map((n) =>
    deliver(store, send, n.userId, n.kind, n.key, DAILY_WINDOW, n.payload)));
  const total = { notices: notices.length, sent: 0, skipped: 0, failed: 0 };
  for (const r of res) {
    if (r.status === "rejected") { total.failed++; console.error("[push] aviso diario", r.reason); continue; }
    total.sent += r.value.sent;
    total.failed += r.value.failed;
    if (r.value.skipped) total.skipped++;
  }
  return total;
}

// ---------- Almacén real (service role) ----------

export function eventStore(sb: SupabaseClient): EventStore {
  return {
    ...supabaseStore(sb),
    async getEvent(kind, id) {
      const { data } = await sb.from(TABLES[kind]).select("*").eq("id", id).maybeSingle();
      if (!data) return null;
      return {
        clientId: kind === "alta" ? data.id : data.client_id,
        live: kind === "dieta" || kind === "entreno" ? data.is_active === true
          : kind === "cita" ? data.status === "confirmada"
          : kind === "respuesta" ? !!data.coach_reply : true,
      };
    },
    async claim(userId, kind, key, minutes) {
      const { data, error } = await sb.rpc("push_claim", { p_user: userId, p_kind: kind, p_key: key, p_minutes: minutes });
      if (error) console.error("[push] push_claim", error.message);
      return (data as string | null) ?? null;
    },
    async release(claimId) {
      await sb.from("push_log").delete().eq("id", claimId);
    },
    async loadDaily() {
      const [people, reviews, status, billing] = await Promise.all([
        sb.from("profiles").select("id,full_name,coach_id,created_at,birth_date,review_every_days").eq("role", "client"),
        sb.rpc("review_overview"),
        sb.from("client_status_log").select("client_id,status,changed_on,created_at"),
        sb.from("client_billing").select("client_id,amount,period,starts_on,next_due,method,note"),
      ]);
      const error = people.error ?? reviews.error ?? status.error ?? billing.error;
      if (error) throw new Error(error.message);
      const last = new Map((reviews.data as { client_id: string; last_review: string | null }[]).map((r) => [r.client_id, r.last_review]));
      return {
        people: (people.data as Omit<DailyPerson, "last_review">[]).map((p) => ({ ...p, last_review: last.get(p.id) ?? null })),
        status: currentStatus(status.data as Parameters<typeof currentStatus>[0]),
        billing: billing.data as Billing[],
      };
    },
  };
}
