"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Registra public/sw.js (solo avisos push, sin caché) y atiende su petición
 * de abrir una ruta al tocar un aviso cuando no puede navegar él mismo.
 */
export default function ServiceWorker() {
  const router = useRouter();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch((e) => console.error("[Push] No se pudo registrar el service worker:", e));
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type === "nea:abrir" && d.url?.startsWith("/") && !d.url.startsWith("//")) router.push(d.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);
  return null;
}
