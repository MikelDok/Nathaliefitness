// Foto de perfil: bucket PRIVADO avatars (0031), un archivo por clienta en
// {su id}/avatar.ext. profiles.avatar_url guarda esa ruta (no una URL): para
// verla hay que firmarla, y la RLS solo deja a ella y a su coach.

import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAX_RAW_IMAGE_BYTES, compressImage } from "@/lib/media";
import { getSupabase } from "@/lib/supabase";

const BUCKET = "avatars";
/** Lado mayor de la foto guardada (se ve como mucho a 72 px). */
const SIDE = 512;
/** Tope del bucket. */
const MAX_BYTES = 2 * 1024 * 1024;
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export type WithAvatar = { id: string; avatar_url?: string | null };

/** URLs firmadas (1 h) de las fotos de una o varias usuarias, por id. Las que no tengan foto no salen. */
export function useAvatars(rows: (WithAvatar | null)[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  // por valor: la lista se recrea en cada render y no hay que volver a firmar
  const key = rows.filter((r) => r?.avatar_url).map((r) => `${r!.id} ${r!.avatar_url}`).sort().join("\n");

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !key) { setUrls({}); return; }
    let alive = true;
    const list = key.split("\n").map((l) => l.split(" "));
    sb.storage.from(BUCKET).createSignedUrls(list.map(([, path]) => path), 3600).then(({ data, error }) => {
      if (error) console.error("[Foto de perfil]", error);
      if (!alive) return;
      const next: Record<string, string> = {};
      data?.forEach((s, i) => { if (s.signedUrl) next[list[i][0]] = s.signedUrl; });
      setUrls(next);
    });
    return () => { alive = false; };
  }, [key]);

  return urls;
}

/** Comprueba y comprime la foto antes de subirla. */
export async function prepareAvatar(file: File): Promise<{ file: File } | { error: string }> {
  if (!file.type.startsWith("image/")) return { error: "Elige una foto (JPG, PNG o WebP)." };
  if (file.size > MAX_RAW_IMAGE_BYTES) return { error: "La foto es demasiado grande para procesarla." };
  const out = await compressImage(file, SIDE, 0.82);
  if (!EXT[out.type]) return { error: "No se pudo leer esa foto (¿HEIC?). Prueba con una captura o un JPG." };
  if (out.size > MAX_BYTES) return { error: "La foto ocupa más de 2 MB. Prueba con otra." };
  return { file: out };
}

/** Borra los archivos de la usuaria, menos el que está en uso. */
async function cleanUp(sb: SupabaseClient, uid: string, keep: string | null) {
  const paths = Object.values(EXT).map((e) => `${uid}/avatar.${e}`).filter((p) => p !== keep);
  const { error } = await sb.storage.from(BUCKET).remove(paths);
  if (error) console.error("[Foto de perfil] No se pudo limpiar la anterior:", error);
}

/** Sube la foto (sustituye a la anterior) y la guarda en su perfil. Devuelve el error o null. */
export async function saveAvatar(sb: SupabaseClient, uid: string, file: File): Promise<string | null> {
  const path = `${uid}/avatar.${EXT[file.type]}`;
  const { error: up } = await sb.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: file.type });
  const { error } = up ? { error: up } : await sb.from("profiles").update({ avatar_url: path }).eq("id", uid);
  if (error) { console.error("[Foto de perfil]", error); return "No se pudo guardar la foto. Inténtalo de nuevo."; }
  await cleanUp(sb, uid, path); // si antes era .png y ahora .jpg, la vieja sobra
  return null;
}

/** Quita la foto: vuelve a salir la inicial. Devuelve el error o null. */
export async function removeAvatar(sb: SupabaseClient, uid: string): Promise<string | null> {
  const { error } = await sb.from("profiles").update({ avatar_url: null }).eq("id", uid);
  if (error) { console.error("[Foto de perfil]", error); return "No se pudo quitar la foto."; }
  await cleanUp(sb, uid, null);
  return null;
}
