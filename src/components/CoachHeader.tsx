"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Apple, BookOpen, Dumbbell, HelpCircle, LayoutDashboard, LayoutTemplate, Lightbulb, ListVideo, LogOut, MessageCircle, Salad, SlidersHorizontal, Wallet,
  type LucideIcon,
} from "lucide-react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { unreadTotal } from "@/lib/chat";
import { getSupabase } from "@/lib/supabase";
import { requireAuth } from "@/lib/config";
import { forgetDevicePush } from "@/lib/push";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import { Avatar, ICON } from "@/components/ui";

// En móvil, rejilla de 3 columnas (icono + etiqueta): todas a la vista sin
// deslizar, con sitio para más filas. Desde md, la fila de chips de siempre.
const nav: { href: string; label: string; Icon: LucideIcon }[] = [
  { href: "/coach/plantillas", label: "Plantillas", Icon: LayoutTemplate },
  { href: "/coach", label: "Resumen", Icon: LayoutDashboard },
  { href: "/coach/programas", label: "Programas", Icon: Dumbbell },
  { href: "/coach/nutricion", label: "Nutrición", Icon: Salad },
  { href: "/coach/ejercicios", label: "Ejercicios", Icon: ListVideo },
  { href: "/coach/sugerencias", label: "Sugerencias", Icon: Lightbulb },
  { href: "/coach/faqs", label: "FAQs", Icon: HelpCircle },
  { href: "/coach/mensajes", label: "Mensajes", Icon: MessageCircle },
  { href: "/coach/pagos", label: "Pagos", Icon: Wallet },
  { href: "/coach/recetas", label: "Recetas", Icon: BookOpen },
  { href: "/coach/alimentos", label: "Alimentos", Icon: Apple },
  { href: "/coach/ajustes", label: "Ajustes", Icon: SlidersHorizontal },
];

/** Contador de no leídos sobre la pestaña Mensajes (dorado; sobre la pestaña activa, en ink, invertido). */
function Badge({ n, active, className = "" }: { n: number; active: boolean; className?: string }) {
  if (n <= 0) return null;
  return (
    <span aria-hidden
      className={`figure flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] tracking-normal ${active ? "bg-accent-ink text-accent" : "bg-accent text-accent-ink"} ${className}`}>
      {n > 99 ? "99+" : n}
    </span>
  );
}

export default function CoachHeader() {
  const router = useRouter();
  const path = usePathname();
  const [name, setName] = useState("");
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!requireAuth) return;
    const sb = getSupabase();
    if (!sb) return;
    sb.auth.getUser().then(async ({ data }) => {
      const u = data.user;
      if (!u) return;
      const { data: p } = await sb
        .from("profiles").select("full_name").eq("id", u.id).maybeSingle();
      setName(p?.full_name || u.email?.split("@")[0] || "");
    });
  }, []);

  // No leídos: al entrar, con Realtime (nuevos y leídos), al volver a la
  // pestaña y al cambiar de pantalla (p. ej. al salir de un chat ya leído)
  const uidRef = useRef("");
  const refreshUnread = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !uidRef.current) return;
    setUnread(await unreadTotal(sb, uidRef.current));
  }, []);
  useEffect(() => {
    if (!requireAuth) return;
    const sb = getSupabase();
    if (!sb) return;
    let channel: RealtimeChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const reload = () => { clearTimeout(timer); timer = setTimeout(() => void refreshUnread(), 300); };
    const onVisible = () => { if (document.visibilityState === "visible") reload(); };
    let alive = true;
    sb.auth.getUser().then(({ data }) => {
      if (!alive || !data.user) return;
      uidRef.current = data.user.id;
      void refreshUnread();
      channel = sb.channel("bandeja:contador")
        .on("postgres_changes", { event: "*", schema: "public", table: "messages" }, reload)
        .subscribe();
    });
    window.addEventListener("focus", reload);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener("focus", reload);
      document.removeEventListener("visibilitychange", onVisible);
      if (channel) sb.removeChannel(channel);
    };
  }, [refreshUnread]);
  useEffect(() => { void refreshUnread(); }, [path, refreshUnread]);

  const isActive = (href: string) => (href === "/coach" ? path === "/coach" : path.startsWith(href));

  /** "Mensajes, 3 sin leer" para lectores de pantalla; el resto, su etiqueta. */
  const badgeLabel = (href: string, label: string) =>
    href === "/coach/mensajes" && unread > 0 ? `${label}, ${unread} sin leer` : undefined;

  async function signOut() {
    const sb = getSupabase();
    await forgetDevicePush(); // este dispositivo deja de recibir avisos de esta cuenta
    if (sb) await sb.auth.signOut();
    router.replace("/login");
  }

  return (
    <header className="border-b border-line pt-[env(safe-area-inset-top)] print:hidden">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-4">
        <Link href="/coach" className="min-w-0">
          <span className="block font-display text-2xl font-bold uppercase leading-none tracking-[0.04em]">
            NEA <span className="text-accent">Fitness</span>
          </span>
          <span className="eyebrow mt-1 block text-[10px]">Panel de la entrenadora</span>
        </Link>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {name && (
            <span className="hidden max-w-40 truncate text-sm font-medium sm:block">{name}</span>
          )}
          {name && <Avatar name={name} size={36} />}
          <ThemeSwitcher compact />
          <button onClick={signOut} aria-label="Cerrar sesión" title="Cerrar sesión"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-surface text-muted">
            <LogOut {...ICON} />
          </button>
        </div>
      </div>
      <nav className="mx-auto grid max-w-5xl grid-cols-3 gap-1.5 px-5 pb-3 md:hidden" aria-label="Secciones del panel">
        {nav.map(({ href, label, Icon }) => {
          const active = isActive(href);
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined}
              aria-label={badgeLabel(href, label)}
              className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 font-display text-[11px] font-semibold uppercase tracking-[0.1em] ${active ? "bg-ink text-bg" : "bg-surface text-muted"}`}>
              <span className="relative">
                <Icon size={20} strokeWidth={1.75} aria-hidden />
                {href === "/coach/mensajes" && (
                  <Badge n={unread} active={active} className="absolute -right-3 -top-2" />
                )}
              </span>
              <span className="max-w-full truncate">{label}</span>
            </Link>
          );
        })}
      </nav>
      <nav className="mx-auto hidden max-w-5xl flex-wrap gap-1 px-5 pb-3 md:flex" aria-label="Secciones del panel">
        {nav.map(({ href, label, Icon }) => {
          const active = isActive(href);
          return (
            <Link key={href} href={href} aria-current={active ? "page" : undefined}
              aria-label={badgeLabel(href, label)}
              className={`chip shrink-0 gap-1.5 ${active ? "chip-active" : ""}`}>
              <Icon size={16} strokeWidth={1.75} aria-hidden />
              {label}
              {href === "/coach/mensajes" && <Badge n={unread} active={active} />}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
