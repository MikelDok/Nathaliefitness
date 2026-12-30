"use client";

import { use, useEffect, useState } from "react";
import { PageHeader } from "@/components/ui";
import Chat from "@/components/Chat";
import UserAvatar from "@/components/UserAvatar";
import { useAvatars, type WithAvatar } from "@/lib/avatars";
import { getSupabase } from "@/lib/supabase";

export default function ChatClienta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [client, setClient] = useState<(WithAvatar & { full_name: string }) | null>(null);
  const avatars = useAvatars([client]);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb) return;
    sb.from("profiles").select("id,full_name,avatar_url").eq("id", id).maybeSingle()
      .then(({ data }) => setClient(data));
  }, [id]);

  return (
    <main className="mx-auto max-w-2xl space-y-7">
      <PageHeader back={`/coach/clientes/${id}`} eyebrow="Mensajes" title={client?.full_name || "Clienta"}
        right={client && <UserAvatar name={client.full_name} url={avatars[id]} size={48} />} />

      <Chat clientId={id} />
    </main>
  );
}
