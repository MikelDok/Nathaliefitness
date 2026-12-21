import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // El service worker de los avisos se revisa siempre (sin caché) para que
  // un cambio en public/sw.js llegue a los móviles en la siguiente visita.
  async headers() {
    return [{
      source: "/sw.js",
      headers: [
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
      ],
    }];
  },
};

export default nextConfig;
