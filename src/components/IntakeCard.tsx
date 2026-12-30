"use client";

// Recordatorio de Inicio mientras falte el cuestionario inicial (0035).

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, ClipboardList } from "lucide-react";
import { ICON } from "@/components/ui";
import { requireAuth } from "@/lib/config";
import { getSupabase } from "@/lib/supabase";

export default function IntakeCard() {
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    const sb = getSupabase();
    if (!requireAuth || !sb) return;
    (async () => {
      const { data: s } = await sb.auth.getSession();
      if (!s.session) return;
      const { data, error } = await sb.from("nutrition_intake").select("client_id").eq("client_id", s.session.user.id).maybeSingle();
      setMissing(!error && !data); // si no se puede leer, no molesta
    })();
  }, []);

  if (!missing) return null;
  return (
    <Link href="/cuestionario" className="card flex items-center gap-3">
      <ClipboardList {...ICON} className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1">
        <span className="eyebrow block text-accent">Pendiente</span>
        <span className="mt-1 block text-sm font-medium">Completa tu cuestionario inicial</span>
        <span className="mt-0.5 block text-xs text-muted">Tu entrenadora lo necesita para preparar tu plan. Son dos minutos.</span>
      </span>
      <ChevronRight {...ICON} className="shrink-0 text-muted" />
    </Link>
  );
}
