"use client";

// Foto de perfil en Perfil: la clienta la sube, la cambia o la quita.

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import UserAvatar from "@/components/UserAvatar";
import { prepareAvatar, removeAvatar, saveAvatar, useAvatars } from "@/lib/avatars";
import { requireAuth } from "@/lib/config";
import { demo } from "@/lib/demo-data";
import { getSupabase } from "@/lib/supabase";
import { useConfirm } from "@/lib/useConfirm";

export default function AvatarEditor() {
  const [me, setMe] = useState<{ id: string; full_name: string; avatar_url: string | null } | null>(
    requireAuth ? null : { id: "demo", full_name: demo.client.name, avatar_url: null });
  // la recién elegida se ve al momento, sin esperar a firmarla
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const del = useConfirm();
  const urls = useAvatars([me]);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  useEffect(() => {
    const sb = requireAuth ? getSupabase() : null;
    if (!sb) return;
    (async () => {
      const { data: u } = await sb.auth.getUser();
      if (!u.user) return;
      const { data } = await sb.from("profiles").select("id,full_name,avatar_url").eq("id", u.user.id).maybeSingle();
      if (data) setMe(data);
    })();
  }, []);

  const shown = preview ?? (me && urls[me.id]) ?? null;
  const has = !!(preview || me?.avatar_url);

  async function pick(raw: File) {
    if (!me) return;
    setMsg(null); setBusy(true);
    const r = await prepareAvatar(raw);
    if ("error" in r) { setBusy(false); setMsg({ text: r.error, ok: false }); return; }
    const sb = requireAuth ? getSupabase() : null;
    const failed = sb ? await saveAvatar(sb, me.id, r.file) : null;
    setBusy(false);
    if (failed) { setMsg({ text: failed, ok: false }); return; }
    setPreview(URL.createObjectURL(r.file));
    setMsg({ text: sb ? "Foto guardada. La ve tu entrenadora." : "En la demo la foto no se guarda.", ok: true });
  }

  async function remove() {
    if (!me || !del.confirm("avatar")) return;
    setMsg(null); setBusy(true);
    const sb = requireAuth ? getSupabase() : null;
    const failed = sb ? await removeAvatar(sb, me.id) : null;
    setBusy(false);
    if (failed) { setMsg({ text: failed, ok: false }); return; }
    setPreview(null);
    setMe({ ...me, avatar_url: null });
  }

  return (
    <section className="flex items-center gap-4" aria-label="Foto de perfil">
      <UserAvatar name={me?.full_name ?? ""} url={shown} size={72} />
      <div className="min-w-0 space-y-1.5">
        <div className="flex flex-wrap gap-1">
          <button onClick={() => input.current?.click()} disabled={busy || !me}
            className="chip gap-1.5 bg-surface text-ink disabled:opacity-60">
            <Camera size={14} strokeWidth={1.75} aria-hidden />
            {busy ? "Guardando…" : has ? "Cambiar foto" : "Subir foto"}
          </button>
          {has && (
            <button onClick={remove} disabled={busy}
              className={`chip disabled:opacity-60 ${del.pending ? "bg-danger/15 text-danger" : "bg-surface text-ink"}`}>
              {del.pending ? "¿Quitar? Toca otra vez" : "Quitar"}
            </button>
          )}
        </div>
        <p role="status" className={`text-xs ${!msg ? "text-muted" : msg.ok ? "text-ok" : "text-danger"}`}>
          {msg?.text ?? "Solo la veis tú y tu entrenadora."}
        </p>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="sr-only"
        tabIndex={-1} aria-hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pick(f); }} />
    </section>
  );
}
