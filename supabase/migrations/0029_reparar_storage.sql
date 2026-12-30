-- ============================================================
-- 0029 — Reparar Storage: buckets, funciones y permisos.
-- Aplicada a mano en producción el 28/12/2026, después de vaciar Storage
-- (se perdieron los buckets y sus permisos). Aquí queda reunida.
--
-- Si se vacía Storage, ejecutar esta migración: vuelve a crear los 3
-- buckets y las 11 policies de storage.objects de la 0005, la 0010 y la
-- 0020, sin cambios. Desde la 0031 incluye también el bucket avatars (4
-- buckets y 16 policies en total). Re-ejecutable. No borra ni recupera archivos.
-- Ejecutar en el SQL Editor DESPUÉS de la 0028 (usa is_coach e is_coach_of).
-- ============================================================

-- ---------- 1. progress-photos (0005): privado ----------
-- Fotos de progreso: la clienta ve su carpeta y la coach SOLO las que ella
-- comparte. No relajar nunca esta regla.
insert into storage.buckets (id, name, public)
values ('progress-photos', 'progress-photos', false)
on conflict (id) do update set public = false;

-- Subir: solo a tu propia carpeta
drop policy if exists "clients upload own photos" on storage.objects;
create policy "clients upload own photos"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'progress-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Ver: tus propias fotos
drop policy if exists "clients read own photos" on storage.objects;
create policy "clients read own photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'progress-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- Borrar: tus propias fotos
drop policy if exists "clients delete own photos" on storage.objects;
create policy "clients delete own photos"
on storage.objects for delete to authenticated
using (
  bucket_id = 'progress-photos'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- La coach ve una foto SOLO si su clienta la marcó como compartida
drop policy if exists "coach reads shared photos" on storage.objects;
create policy "coach reads shared photos"
on storage.objects for select to authenticated
using (
  bucket_id = 'progress-photos'
  and exists (
    select 1 from public.progress_photos pp
    where pp.storage_path = name
      and pp.shared_with_coach
      and public.is_coach_of(pp.client_id)
  )
);

-- ---------- 2. chat-media (0010): privado, 30 MB, imágenes y vídeos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-media', 'chat-media', false, 31457280,
  array['image/jpeg','image/png','image/webp','image/gif',
        'video/mp4','video/quicktime','video/webm']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ¿Puede el usuario actual entrar en la carpeta de este fichero?
-- Compara en texto (sin castear a uuid) para que una ruta rara deniegue
-- en vez de reventar con un error de casteo.
create or replace function public.in_chat_thread(object_name text)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id::text = (storage.foldername(object_name))[1]
      and (p.id = auth.uid() or p.coach_id = auth.uid())
  );
$$;

drop policy if exists "chat media read" on storage.objects;
create policy "chat media read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-media' and public.in_chat_thread(name));

drop policy if exists "chat media upload" on storage.objects;
create policy "chat media upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-media' and public.in_chat_thread(name));

-- Borrado: para limpiar el fichero si falla el insert del mensaje.
drop policy if exists "chat media delete" on storage.objects;
create policy "chat media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-media' and public.in_chat_thread(name));

-- ---------- 3. recipe-photos (0020): público, 5 MB, solo imágenes ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recipe-photos', 'recipe-photos', true, 5242880,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ¿Apunta alguna comida o receta a este archivo? security definer: mira
-- TODAS las comidas y recetas, no solo las que la RLS deja ver.
-- La URL pública termina en /recipe-photos/{ruta}.
create or replace function public.recipe_photo_in_use(object_name text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.meals m
                 where right(m.photo_url, length(object_name) + 15) = '/recipe-photos/' || object_name)
      or exists (select 1 from public.recipes r
                 where right(r.photo_url, length(object_name) + 15) = '/recipe-photos/' || object_name);
$$;
grant execute on function public.recipe_photo_in_use(text) to authenticated;

-- Leer: el bucket es público (la URL pública no pasa por la RLS). Esta
-- policy es para la API (borrar y sobrescribir piden también select) y
-- solo deja ver la carpeta propia.
drop policy if exists "recipe photos coach select" on storage.objects;
create policy "recipe photos coach select" on storage.objects for select to authenticated
  using (bucket_id = 'recipe-photos'
         and (storage.foldername(name))[1] = auth.uid()::text
         and public.is_coach());

drop policy if exists "recipe photos coach insert" on storage.objects;
create policy "recipe photos coach insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'recipe-photos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.is_coach());

drop policy if exists "recipe photos coach update" on storage.objects;
create policy "recipe photos coach update" on storage.objects for update to authenticated
  using (bucket_id = 'recipe-photos'
         and (storage.foldername(name))[1] = auth.uid()::text
         and public.is_coach())
  with check (bucket_id = 'recipe-photos'
              and (storage.foldername(name))[1] = auth.uid()::text
              and public.is_coach());

-- Borrar: solo en su carpeta y solo si ninguna comida ni receta la usa
-- (si está en uso, el borrado no da error: simplemente no borra nada).
drop policy if exists "recipe photos coach delete" on storage.objects;
create policy "recipe photos coach delete" on storage.objects for delete to authenticated
  using (bucket_id = 'recipe-photos'
         and (storage.foldername(name))[1] = auth.uid()::text
         and public.is_coach()
         and not public.recipe_photo_in_use(name));

-- ---------- 4. avatars (0031): privado, 2 MB, solo imágenes ----------
-- Añadido después de aplicarla en producción (allí lo crea la 0031).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152,
        array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Cada usuaria, solo su archivo: {su id}/avatar.jpg|jpeg|png|webp. Cambiar la
-- foto sobrescribe (upsert), que pide permiso de insert, select y update.
drop policy if exists "avatar own select" on storage.objects;
create policy "avatar own select" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and name ~ ('^' || auth.uid()::text || '/avatar\.(jpg|jpeg|png|webp)$'));

drop policy if exists "avatar own insert" on storage.objects;
create policy "avatar own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and name ~ ('^' || auth.uid()::text || '/avatar\.(jpg|jpeg|png|webp)$'));

drop policy if exists "avatar own update" on storage.objects;
create policy "avatar own update" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and name ~ ('^' || auth.uid()::text || '/avatar\.(jpg|jpeg|png|webp)$'))
  with check (bucket_id = 'avatars' and name ~ ('^' || auth.uid()::text || '/avatar\.(jpg|jpeg|png|webp)$'));

drop policy if exists "avatar own delete" on storage.objects;
create policy "avatar own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and name ~ ('^' || auth.uid()::text || '/avatar\.(jpg|jpeg|png|webp)$'));

-- La coach ve (solo ver) la de sus clientas. Compara en texto, sin castear a uuid.
drop policy if exists "avatar coach select" on storage.objects;
create policy "avatar coach select" on storage.objects for select to authenticated
  using (
    bucket_id = 'avatars'
    and exists (
      select 1 from public.profiles p
      where p.id::text = (storage.foldername(name))[1]
        and p.coach_id = auth.uid()
    )
  );

-- ---------- Comprobación ----------
-- La tercera columna: recipe-photos es público y los otros tres, privados.
select
  (select count(*) from storage.buckets
    where id in ('progress-photos', 'chat-media', 'recipe-photos', 'avatars')) as buckets,
  (select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname in (
      'clients upload own photos', 'clients read own photos', 'clients delete own photos', 'coach reads shared photos',
      'chat media read', 'chat media upload', 'chat media delete',
      'recipe photos coach select', 'recipe photos coach insert', 'recipe photos coach update', 'recipe photos coach delete',
      'avatar own select', 'avatar own insert', 'avatar own update', 'avatar own delete', 'avatar coach select')) as policies,
  (select bool_and(public = (id = 'recipe-photos')) from storage.buckets
    where id in ('progress-photos', 'chat-media', 'recipe-photos', 'avatars')) as visibilidad_correcta;
-- Esperado: 4 | 16 | true
