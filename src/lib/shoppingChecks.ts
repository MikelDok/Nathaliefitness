// Casillas de la lista de la compra (shopping_checks, 0031): lo que marca la
// clienta se guarda por plan y semana, y se ve igual en todos sus móviles.
//
// Cada toque se ve al momento y queda "pendiente" hasta que Supabase lo
// confirma: en el súper suele fallar la cobertura. Lo pendiente se reenvía con
// el siguiente toque, al volver la conexión y al volver a la app.

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";

type Op = { week: number; key: string; on: boolean };
const id = (week: number, key: string) => `${week}#${key}`;
/** Claves por borrado: van en la URL de la petición. */
const CHUNK = 50;

/** `planId` y `uid` null (demo o sin plan): las casillas funcionan solo en pantalla. */
export function useShoppingChecks(planId: string | null, uid: string | null) {
  const [marks, setMarks] = useState<Map<string, Op>>(new Map());
  const [failed, setFailed] = useState(false);
  const pending = useRef(new Map<string, Op>());
  // una operación detrás de otra: marcar y desmarcar deprisa no se cruzan
  const chain = useRef<Promise<void>>(Promise.resolve());

  /** Envía lo pendiente; lo que se vuelva a tocar mientras tanto se queda para la siguiente. */
  const flush = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !planId || !uid || !pending.current.size) return;
    const ops = [...pending.current.values()];
    const done = (list: Op[]) => list.forEach((o) => {
      if (pending.current.get(id(o.week, o.key)) === o) pending.current.delete(id(o.week, o.key));
    });

    const on = ops.filter((o) => o.on);
    if (on.length) {
      const { error } = await sb.from("shopping_checks").upsert(
        on.map((o) => ({ client_id: uid, plan_id: planId, week: o.week, item_key: o.key, checked_at: new Date().toISOString() })),
        { onConflict: "client_id,plan_id,week,item_key" });
      if (error) throw error;
      done(on);
    }
    for (const week of new Set(ops.filter((o) => !o.on).map((o) => o.week))) {
      const off = ops.filter((o) => !o.on && o.week === week);
      for (let i = 0; i < off.length; i += CHUNK) {
        const part = off.slice(i, i + CHUNK);
        const { error } = await sb.from("shopping_checks").delete()
          .eq("client_id", uid).eq("plan_id", planId).eq("week", week).in("item_key", part.map((o) => o.key));
        if (error) throw error;
        done(part);
      }
    }
  }, [planId, uid]);

  /** Lee lo guardado (de este u otro móvil) y le pone encima lo pendiente. */
  const load = useCallback(async () => {
    const sb = getSupabase();
    if (!sb || !planId || !uid) return;
    const { data, error } = await sb.from("shopping_checks").select("week,item_key")
      .eq("client_id", uid).eq("plan_id", planId);
    if (error) throw error;
    const next = new Map<string, Op>();
    (data as { week: number; item_key: string }[]).forEach((r) =>
      next.set(id(r.week, r.item_key), { week: r.week, key: r.item_key, on: true }));
    pending.current.forEach((o, k) => { if (o.on) next.set(k, o); else next.delete(k); });
    setMarks(next);
  }, [planId, uid]);

  const queue = useCallback((...steps: (() => Promise<void>)[]) => {
    chain.current = chain.current.then(async () => {
      try {
        for (const step of steps) await step();
        setFailed(false);
      } catch (e) {
        console.error("[Compra] No se pudieron sincronizar las casillas:", e);
        setFailed(true);
      }
    });
  }, []);

  useEffect(() => {
    if (!planId || !uid) return;
    queue(load);
    // al volver a la app o a la conexión: primero lo mío y luego lo del otro móvil
    const sync = () => { if (document.visibilityState === "visible") queue(flush, load); };
    window.addEventListener("focus", sync);
    window.addEventListener("online", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("online", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [planId, uid, queue, flush, load]);

  function apply(ops: Op[]) {
    const next = new Map(marks);
    ops.forEach((o) => {
      const k = id(o.week, o.key);
      if (o.on) next.set(k, o); else next.delete(k);
      if (planId && uid) pending.current.set(k, o);
    });
    setMarks(next);
    if (planId && uid) queue(flush);
  }

  const isOn = (week: number, key: string) => marks.has(id(week, key));
  return {
    isOn,
    toggle: (week: number, key: string) => apply([{ week, key, on: !isOn(week, key) }]),
    /** Desmarca toda la semana, también lo que hoy no sale en la lista. */
    clear: (week: number) => apply([...marks.values()].filter((o) => o.week === week).map((o) => ({ ...o, on: false }))),
    /** true si lo último no se ha podido leer o guardar */
    failed,
  };
}
