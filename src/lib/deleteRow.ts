import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Borra una fila y comprueba que se ha borrado. La RLS no da error si la
 * sesión no puede borrarla: Supabase responde bien con 0 filas, y sin mirar
 * eso la pantalla decía "borrado" sin serlo. Devuelve null si se ha borrado
 * o el motivo para enseñarlo. `inUse`: texto si otra tabla depende de ella.
 */
export async function deleteRow(
  sb: SupabaseClient, table: string, id: string, inUse = "No se pudo borrar: se está usando en otro sitio.",
): Promise<string | null> {
  const { data, error } = await sb.from(table).delete().eq("id", id).select("id");
  if (error) {
    console.error(`[Borrar] ${table}`, error);
    return error.code === "23503" ? inUse : "No se pudo borrar. Comprueba la conexión e inténtalo de nuevo.";
  }
  if (!data?.length) return "No se ha borrado: ya no existe o esta cuenta no puede borrarlo. Recarga la página.";
  return null;
}
