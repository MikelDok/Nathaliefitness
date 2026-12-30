"use client";

// Bandeja de chats de la entrenadora: una fila por clienta, estilo WhatsApp.
// Sin migración: lee `messages` con la RLS de siempre y agrega aquí (ver
// CLAUDE.md, "Bandeja de chats", para cuándo convendría una vista o RPC).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { Camera, MessageCircle, Video } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/ui";
import UserAvatar from "@/components/UserAvatar";
import { useAvatars } from "@/lib/avatars";
import { getSupabase } from "@/lib/supabase";
import {
  MESSAGE_SELECT, inboxTime, messagePreview, unreadByThread, type ChatMessage,
} from "@/lib/chat";

type Client = { id: string; full_name: string; avatar_url: string | null };
type Thread = { client: Client; last: ChatMessage | null; unread: number };

/** Mensajes recientes que se leen de una vez; las clientas que no salgan ahí se consultan aparte. */
const RECENT = 300;

export default function Bandeja() {
  const [threads, setThreads] = useState<Thread[]>([]);
  const avatars = useAvatars(threads.map((t) => t.client));
  const [me, setMe] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  // hora de referencia de "Ayer", "Lunes"…: se renueva en cada carga
  const [now, setNow] = useState(() => new Date());

  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb) { setLoading(false); return; }
    const { data: u } = await sb.auth.getUser();
    const uid = u.user?.id;
    if (!uid) { setLoading(false); return; }
    setMe(uid);

    const [{ data: cl, error: e1 }, { data: recent, error: e2 }, unread] = await Promise.all([
      sb.from("profiles").select("id, full_name, avatar_url").eq("coach_id", uid).eq("role", "client").order("full_name"),
      sb.from("messages").select(MESSAGE_SELECT).order("created_at", { ascending: false }).limit(RECENT),
      unreadByThread(sb, uid),
    ]);
    if (e1 || e2) setErr("No se pudieron cargar todos los mensajes.");
    const clients = (cl as Client[]) || [];

    // el último mensaje de cada hilo: el primero que aparece (vienen del más nuevo al más viejo)
    const last = new Map<string, ChatMessage>();
    ((recent as ChatMessage[]) || []).forEach((m) => { if (!last.has(m.client_id)) last.set(m.client_id, m); });
    // si había más de RECENT mensajes, puede faltar alguna clienta: una consulta por cada una
    if ((recent || []).length === RECENT) {
      const missing = clients.filter((c) => !last.has(c.id));
      const found = await Promise.all(missing.map((c) =>
        sb.from("messages").select(MESSAGE_SELECT).eq("client_id", c.id)
          .order("created_at", { ascending: false }).limit(1).maybeSingle()));
      found.forEach(({ data }) => { if (data) last.set((data as ChatMessage).client_id, data as ChatMessage); });
    }

    const list: Thread[] = clients.map((c) => ({ client: c, last: last.get(c.id) ?? null, unread: unread[c.id] || 0 }));
    // la última actividad primero; sin mensajes, al final y por nombre
    list.sort((a, b) => {
      if (a.last && b.last) return b.last.created_at.localeCompare(a.last.created_at);
      if (a.last) return -1;
      if (b.last) return 1;
      return a.client.full_name.localeCompare(b.client.full_name, "es");
    });
    setThreads(list);
    setNow(new Date());
    setLoading(false);
  }, []);

  // Realtime (mensajes nuevos y leídos) + recarga al volver a la pestaña
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const sb = getSupabase();
    if (!sb) { setLoading(false); return; }
    void load();
    // varias filas leídas de golpe llegan como varios eventos: una sola recarga
    const reload = () => { clearTimeout(timer.current); timer.current = setTimeout(() => void load(), 300); };
    const channel: RealtimeChannel = sb.channel("bandeja:lista")
      .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, reload)
      .subscribe();
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", onVisible);
      sb.removeChannel(channel);
    };
  }, [load]);

  const totalUnread = threads.reduce((s, t) => s + t.unread, 0);

  return (
    <main className="mx-auto max-w-2xl space-y-7">
      <PageHeader eyebrow="Chat" title="Mensajes">
        {!loading && threads.length > 0 && (totalUnread > 0
          ? `${totalUnread} sin leer`
          : "Todo leído")}
      </PageHeader>

      {err && <p className="rounded-xl bg-danger/15 p-3 text-xs text-danger">{err}</p>}

      {loading ? (
        <p className="text-sm text-muted">Cargando…</p>
      ) : threads.length === 0 ? (
        <EmptyState icon={MessageCircle}>Aún no tienes clientas. Sus chats aparecerán aquí.</EmptyState>
      ) : (
        <ul className="divide-y divide-line">
          {threads.map(({ client, last, unread }) => {
            const mine = last?.sender_id === me;
            const preview = last ? messagePreview(last) : "";
            const FileIcon = last?.kind === "image" ? Camera : last?.kind === "video" ? Video : null;
            const label = [
              client.full_name,
              unread > 0 ? `${unread} sin leer` : null,
              last ? `${mine ? "Tú" : "Último"}: ${preview || "mensaje"}, ${inboxTime(last.created_at, now)}` : "sin mensajes",
            ].filter(Boolean).join(" · ");
            return (
              <li key={client.id}>
                <Link href={`/coach/clientes/${client.id}/chat`} aria-label={label}
                  className="flex items-center gap-3 py-3">
                  <UserAvatar name={client.full_name} url={avatars[client.id]} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className={`truncate ${unread > 0 ? "font-bold" : "font-medium"}`}>{client.full_name}</p>
                      {last && (
                        <span className={`shrink-0 text-xs ${unread > 0 ? "font-bold text-accent" : "text-muted"}`}>
                          {inboxTime(last.created_at, now)}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-3">
                      <p className={`flex min-w-0 flex-1 items-center gap-1 text-sm ${unread > 0 ? "text-ink" : "text-muted"}`}>
                        {!last ? (
                          <span className="truncate italic">Sin mensajes</span>
                        ) : (
                          <>
                            {mine && <span className="shrink-0">Tú:</span>}
                            {FileIcon && <FileIcon size={14} strokeWidth={1.75} aria-hidden className="shrink-0" />}
                            <span className="truncate">{preview}</span>
                          </>
                        )}
                      </p>
                      {unread > 0 && (
                        <span aria-hidden
                          className="figure flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] text-accent-ink">
                          {unread > 99 ? "99+" : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
