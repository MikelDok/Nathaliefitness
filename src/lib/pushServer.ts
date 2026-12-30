// Envío de avisos push: piezas comunes y chat. SOLO servidor (rutas
// /api/push/*). Los avisos automáticos están en src/lib/pushEvents.ts.
// Sin imports "@/": scripts/probar-push.mjs lo transpila y lo prueba solo,
// con un almacén falso y un servicio push local (sin datos reales).
//
// Privacidad: el aviso NUNCA lleva el texto del mensaje (puede haber datos
// de salud y se ve con el móvil bloqueado): "Nathalie te ha escrito".

import { timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export type PushSub = { endpoint: string; p256dh: string; auth: string };

/** Lo que recibe el service worker (public/sw.js). */
export type PushPayload = {
  title: string;
  body: string;
  /** mismo tag = el aviso anterior de esa conversación se reemplaza */
  tag: string;
  /** ruta que se abre al tocar */
  url: string;
};

type Msg = { id: string; client_id: string; sender_id: string };
type Profile = { id: string; full_name: string | null; role: string; coach_id: string | null };

/** Lo que necesita el envío de la base de datos (Supabase con service role, o uno falso en la prueba). */
export type PushStore = {
  getMessage(id: string): Promise<Msg | null>;
  getProfile(id: string): Promise<Profile | null>;
  /** no leídos del hilo enviados por la otra persona */
  countUnread(clientId: string, recipientId: string): Promise<number>;
  getSubscriptions(userId: string): Promise<PushSub[]>;
  deleteSubscription(endpoint: string): Promise<void>;
  touchSubscriptions(endpoints: string[]): Promise<void>;
  /** ¿ha desactivado ese tipo de aviso? (push_muted, 0034) */
  isMuted(userId: string, kind: string): Promise<boolean>;
};

/** Envía un aviso cifrado a un dispositivo (web-push.sendNotification). */
export type Sender = (sub: PushSub, payload: string) => Promise<unknown>;

/** Etiqueta del aviso de una conversación. Igual que chatTag de src/lib/chat.ts (Chat la usa para cerrarlo al leer). */
export const chatTag = (clientId: string) => `chat-${clientId}`;

export const firstName = (full: string | null | undefined) => (full || "").trim().split(/\s+/)[0] || "";

/** "Nathalie te ha escrito" + "3 mensajes nuevos". */
export function chatPayload(o: {
  senderName: string | null;
  senderIsCoach: boolean;
  clientId: string;
  unread: number;
}): PushPayload {
  const who = firstName(o.senderName) || (o.senderIsCoach ? "Tu entrenadora" : "Una clienta");
  const n = Math.max(1, o.unread);
  return {
    title: `${who} te ha escrito`,
    body: n === 1 ? "1 mensaje nuevo" : `${n} mensajes nuevos`,
    tag: chatTag(o.clientId),
    url: o.senderIsCoach ? "/mensajes" : `/coach/clientes/${o.clientId}/chat`,
  };
}

export function testPayload(): PushPayload {
  return {
    title: "Avisos activados",
    body: "Así te llegarán los avisos.",
    tag: "prueba",
    url: "/",
  };
}

/** Compara el secreto en tiempo constante. "Bearer <secreto>". */
export function checkSecret(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** El servicio push dice que esa suscripción ya no existe: se borra. */
const gone = (e: unknown) => {
  const s = (e as { statusCode?: number })?.statusCode;
  return s === 404 || s === 410;
};

export type SendResult = { sent: number; removed: number; failed: number };

/** Envía a todos los dispositivos de una usuaria; borra los caducados. */
export async function sendToUser(store: PushStore, send: Sender, userId: string, p: PushPayload): Promise<SendResult> {
  const subs = await store.getSubscriptions(userId);
  const payload = JSON.stringify(p);
  const r: SendResult = { sent: 0, removed: 0, failed: 0 };
  const ok: string[] = [];
  await Promise.all(subs.map(async (s) => {
    try {
      await send(s, payload);
      r.sent++; ok.push(s.endpoint);
    } catch (e) {
      if (gone(e)) { r.removed++; await store.deleteSubscription(s.endpoint); }
      else { r.failed++; console.error("[push] envío fallido", (e as { statusCode?: number })?.statusCode, (e as Error)?.message); }
    }
  }));
  if (ok.length) await store.touchSubscriptions(ok);
  return r;
}

/** Mensaje nuevo → aviso a la otra persona del hilo. */
export async function notifyMessage(store: PushStore, send: Sender, messageId: string)
  : Promise<SendResult & { skipped?: string }> {
  const none = { sent: 0, removed: 0, failed: 0 };
  const m = await store.getMessage(messageId);
  if (!m) return { ...none, skipped: "mensaje no encontrado" };

  const senderIsClient = m.sender_id === m.client_id;
  let recipient: string | null;
  let sender: Profile | null;
  if (senderIsClient) {
    sender = await store.getProfile(m.client_id);
    recipient = sender?.coach_id ?? null;
  } else {
    sender = await store.getProfile(m.sender_id);
    recipient = m.client_id;
  }
  if (!recipient) return { ...none, skipped: "sin destinataria" };

  if (await store.isMuted(recipient, "chat")) return { ...none, skipped: "desactivado" };

  const unread = await store.countUnread(m.client_id, recipient);
  if (unread === 0) return { ...none, skipped: "ya leído" }; // lo ha leído con el chat abierto

  return sendToUser(store, send, recipient, chatPayload({
    senderName: sender?.full_name ?? null,
    senderIsCoach: !senderIsClient,
    clientId: m.client_id,
    unread,
  }));
}

/** Almacén real: Supabase con la service role (salta la RLS, solo en el servidor). */
export function supabaseStore(sb: SupabaseClient): PushStore {
  return {
    async getMessage(id) {
      const { data } = await sb.from("messages").select("id,client_id,sender_id").eq("id", id).maybeSingle();
      return (data as Msg | null) ?? null;
    },
    async getProfile(id) {
      const { data } = await sb.from("profiles").select("id,full_name,role,coach_id").eq("id", id).maybeSingle();
      return (data as Profile | null) ?? null;
    },
    async countUnread(clientId, recipientId) {
      const { count } = await sb.from("messages").select("id", { count: "exact", head: true })
        .eq("client_id", clientId).neq("sender_id", recipientId).is("read_at", null);
      return count ?? 0;
    },
    async getSubscriptions(userId) {
      const { data } = await sb.from("push_subscriptions").select("endpoint,p256dh,auth").eq("user_id", userId);
      return (data as PushSub[] | null) ?? [];
    },
    async deleteSubscription(endpoint) {
      await sb.from("push_subscriptions").delete().eq("endpoint", endpoint);
    },
    async touchSubscriptions(endpoints) {
      await sb.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).in("endpoint", endpoints);
    },
    async isMuted(userId, kind) {
      // si no se puede leer (p. ej. sin la 0034), el aviso sale
      const { data } = await sb.from("push_muted").select("kind").eq("user_id", userId).eq("kind", kind).maybeSingle();
      return !!data;
    },
  };
}
