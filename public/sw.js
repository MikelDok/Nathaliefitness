// Service worker de NEA FITNESS: SOLO avisos push (fase 1, chat).
// Sin caché offline ni manejador de fetch: la app carga de la red como
// siempre. Lo registra components/ServiceWorker.tsx.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// El servidor manda { title, body, tag, url } (src/lib/pushServer.ts).
// Nunca lleva el texto del mensaje. iOS exige mostrar SIEMPRE un aviso.
self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { /* sin datos */ }
  const title = d.title || "NEA FITNESS";
  event.waitUntil(self.registration.showNotification(title, {
    body: d.body || "Tienes un mensaje nuevo",
    tag: d.tag || "nea",
    // mismo tag: reemplaza el aviso anterior de esa conversación, pero vuelve a sonar
    renotify: !!d.tag,
    icon: "/icon-192.png",
    data: { url: d.url || "/" },
  }));
});

// Al tocar: si la app ya está abierta, se enfoca y va a la ruta; si no, se abre.
// Sin sesión, la ruta manda al login y, al entrar, vuelve aquí (?next=).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === target.origin);
    if (win) {
      await win.focus();
      if (new URL(win.url).pathname !== target.pathname) {
        try { await win.navigate(target.href); }
        catch { win.postMessage({ type: "nea:abrir", url: target.pathname + target.search }); }
      }
      return;
    }
    await self.clients.openWindow(target.href);
  })());
});
