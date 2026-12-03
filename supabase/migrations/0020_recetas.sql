-- ============================================================
-- 0020 — Biblioteca de recetas de la entrenadora.
--
--  · recipe_categories: secciones propias de la coach ("Desayunos 300
--    kcal"…), con nombre libre y orden.
--  · recipes: nombre, kcal y macros, ingredientes (una línea por
--    ingrediente, como meals.ingredients), instrucciones y foto.
--    Solo las ve y toca su coach: la clienta NO lee recetas. Al añadir una
--    receta a un plan, la app la COPIA en meals (cambiarla o borrarla
--    después no toca los planes).
--  · Bucket PÚBLICO recipe-photos (fotos de platos, no datos personales):
--    rutas {coach_id}/{uuid}.jpg. Solo la coach sube, cambia y borra en su
--    carpeta. Un archivo al que apunte cualquier meals.photo_url (o
--    recipes.photo_url) NO se puede borrar: lo impide la policy de delete.
--
-- Re-ejecutable. Ejecutar en el SQL Editor de Supabase.
-- ============================================================

-- ---------- ¿Es coach la usuaria actual? ----------
-- security definer: no depende de la RLS de profiles.
create or replace function public.is_coach()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'coach');
$$;
grant execute on function public.is_coach() to authenticated;

-- ---------- 1. Categorías ----------
create table if not exists public.recipe_categories (
  id         uuid primary key default uuid_generate_v4(),
  coach_id   uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  name       text not null check (length(btrim(name)) between 1 and 80),
  position   int  not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists recipe_categories_coach_idx on public.recipe_categories (coach_id, position);

alter table public.recipe_categories enable row level security;

drop policy if exists "coach manages own recipe categories" on public.recipe_categories;
create policy "coach manages own recipe categories" on public.recipe_categories
  for all to authenticated
  using (coach_id = auth.uid() and public.is_coach())
  with check (coach_id = auth.uid() and public.is_coach());

-- ---------- 2. Recetas ----------
create table if not exists public.recipes (
  id           uuid primary key default uuid_generate_v4(),
  coach_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  category_id  uuid references public.recipe_categories(id) on delete set null,
  name         text not null check (length(btrim(name)) between 1 and 200),
  kcal         numeric(6,1),
  protein_g    numeric(6,1),
  fat_g        numeric(6,1),
  carbs_g      numeric(6,1),
  ingredients  jsonb,               -- ["120 g pan", "80 g jamón serrano"]
  instructions text,
  photo_url    text,                -- URL pública de recipe-photos
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists recipes_coach_idx on public.recipes (coach_id, category_id);

alter table public.recipes enable row level security;

-- La categoría, si la hay, tiene que ser de la misma coach.
drop policy if exists "coach manages own recipes" on public.recipes;
create policy "coach manages own recipes" on public.recipes
  for all to authenticated
  using (coach_id = auth.uid() and public.is_coach())
  with check (
    coach_id = auth.uid() and public.is_coach()
    and (category_id is null or exists (
      select 1 from public.recipe_categories c
      where c.id = category_id and c.coach_id = auth.uid()))
  );

-- updated_at automático (touch_updated_at es de la 0013; se recrea por si acaso)
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists recipes_touch on public.recipes;
create trigger recipes_touch before update on public.recipes
  for each row execute function public.touch_updated_at();

-- ---------- 3. Storage: bucket público recipe-photos ----------
-- 5 MB por foto (la app las comprime antes) y solo imágenes. Se aplica en
-- el servidor, no solo en el navegador.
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

-- ---------- Comprobación ----------
-- meals.photo_url existe desde la 0001 y la clienta sigue leyendo las
-- comidas de su plan con "client reads own meals" (no se toca).
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'meals' and column_name = 'photo_url') as meals_photo_url,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename = 'meals' and policyname = 'client reads own meals') as clienta_lee_comidas,
  (select count(*) from pg_policies
    where schemaname = 'public' and tablename in ('recipe_categories', 'recipes')) as policies_recetas,
  (select count(*) from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname like 'recipe photos%') as policies_bucket,
  (select public from storage.buckets where id = 'recipe-photos') as bucket_publico;
-- Esperado: 1 | 1 | 2 | 4 | true
