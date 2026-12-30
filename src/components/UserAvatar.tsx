"use client";

import { useState } from "react";
import { Avatar } from "@/components/ui";

/** Foto de perfil redonda; sin foto (o si no carga), la inicial de siempre. */
export default function UserAvatar({ name, url, size = 40 }: { name: string; url?: string | null; size?: number }) {
  const [broken, setBroken] = useState<string | null>(null);
  if (!url || broken === url) return <Avatar name={name} size={size} />;
  return (
    // decorativa: el nombre siempre va al lado
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" width={size} height={size} decoding="async" onError={() => setBroken(url)}
      style={{ width: size, height: size }} className="shrink-0 rounded-full bg-raised object-cover" />
  );
}
