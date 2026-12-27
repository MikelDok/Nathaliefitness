"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { requireAuth } from "@/lib/config";
import { loginPath } from "@/lib/auth";

/**
 * Protege el panel. Sin sesión -> login. Si no es coach -> app de cliente.
 * La sesión se comparte entre pestañas: si en otra se entra con otra cuenta,
 * aquí se cierra lo que hay en pantalla y se vuelve a comprobar quién es.
 */
export default function CoachGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(!requireAuth);
  const uid = useRef<string | null>(null); // la coach con la que se abrió el panel

  useEffect(() => {
    if (!requireAuth) return;
    const sb = getSupabase();
    if (!sb) { setReady(true); return; }
    (async () => {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) { router.replace(loginPath()); return; }
      const { data: p } = await sb
        .from("profiles").select("role").eq("id", s.session.user.id).maybeSingle();
      if (p?.role !== "coach") { router.replace("/"); return; }
      uid.current = s.session.user.id;
      setReady(true);
    })();

    const check = (current: string | null) => {
      if (!uid.current || current === uid.current) return;
      uid.current = null;
      setReady(false);
      if (current) window.location.reload(); // otra cuenta: se entra de cero
      else router.replace(loginPath());
    };
    const { data: sub } = sb.auth.onAuthStateChange((_e, session) => check(session?.user.id ?? null));
    // una pestaña dormida puede no enterarse del cambio: se mira al volver a ella
    const onVisible = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await sb.auth.getSession();
      if (!error) check(data.session?.user.id ?? null);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => { sub.subscription.unsubscribe(); document.removeEventListener("visibilitychange", onVisible); };
  }, [router]);

  if (!ready) return null;
  return <>{children}</>;
}
