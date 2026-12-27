-- ============================================================
-- 0025 — Base de alimentos de la entrenadora (contador de macros).
--
--  · foods: alimentos con kcal, proteína, grasa e hidratos POR 100 g.
--    coach_id null = base común importada (BEDCA u otra, de solo lectura
--    desde la app); con coach_id, los de esa coach: 'propio' (creado a
--    mano) u 'off' (producto de Open Food Facts guardado al usarlo).
--  · food_usage: historial de la coach (últimos gramos y veces por
--    alimento y franja). slot '' = sin franja (pantalla Alimentos); el
--    editor del día guardará la suya.
--  · register_food_use(): apunta un uso (suma 1 y actualiza gramos y
--    fecha) en una sola sentencia. Security invoker: manda la RLS.
--  · Las clientas NO ven ni escriben nada de esto, y anon tampoco.
--
-- Re-ejecutable. Ejecutar en el SQL Editor DESPUÉS de 0024.
-- ============================================================

-- ---------- 0. Búsqueda sin tildes ni mayúsculas ----------
-- Las dos extensiones vienen incluidas en Supabase (solo hay que activarlas).
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- unaccent() no es immutable y no vale para una columna generada: se
-- envuelve en una función que sí lo declara (el diccionario no cambia).
create or replace function public.food_search_text(t text)
returns text
language sql immutable parallel safe set search_path = public, extensions as $$
  select lower(unaccent(coalesce(t, '')));
$$;
revoke all on function public.food_search_text(text) from public, anon;
-- la columna generada la calcula quien inserta: necesita execute
grant execute on function public.food_search_text(text) to authenticated, service_role;

-- ---------- 1. Alimentos ----------
create table if not exists public.foods (
  id          uuid primary key default gen_random_uuid(),
  coach_id    uuid references public.profiles(id) on delete cascade,  -- null = base común
  source      text not null check (source in ('bedca', 'off', 'propio')),
  source_ref  text,                        -- código de barras o id de BEDCA
  name        text not null check (length(btrim(name)) between 1 and 200),
  brand       text,
  kcal        numeric(6,1) not null check (kcal >= 0),       -- todo por 100 g
  protein_g   numeric(6,1) not null check (protein_g >= 0),
  fat_g       numeric(6,1) not null check (fat_g >= 0),
  carbs_g     numeric(6,1) not null check (carbs_g >= 0),
  search_text text generated always as
    (public.food_search_text(name || ' ' || coalesce(brand, ''))) stored,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create unique index if not exists foods_source_ref_idx
  on public.foods (source, source_ref) where source_ref is not null;
create index if not exists foods_coach_idx on public.foods (coach_id);
create index if not exists foods_search_idx
  on public.foods using gin (search_text gin_trgm_ops);

drop trigger if exists foods_touch on public.foods;
create trigger foods_touch before update on public.foods
  for each row execute function public.touch_updated_at();   -- de la 0013/0020

-- ---------- 2. Historial de uso ----------
create table if not exists public.food_usage (
  coach_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  food_id      uuid not null references public.foods(id) on delete cascade,
  slot         text not null default '',
  last_grams   numeric(6,1) not null check (last_grams > 0),
  uses         int not null default 1 check (uses > 0),
  last_used_at timestamptz not null default now(),
  primary key (coach_id, food_id, slot)
);
create index if not exists food_usage_recent_idx on public.food_usage (coach_id, last_used_at desc);

-- ---------- 3. RLS ----------
alter table public.foods enable row level security;
alter table public.food_usage enable row level security;

revoke all on public.foods, public.food_usage from anon;
grant select, insert, update, delete on public.foods, public.food_usage to authenticated;

drop policy if exists "coach reads foods" on public.foods;
create policy "coach reads foods" on public.foods for select to authenticated
  using ((select public.is_coach()) and (coach_id is null or coach_id = (select auth.uid())));

-- Escribir: solo los suyos. La base común (coach_id null) no se toca desde la app.
drop policy if exists "coach inserts own foods" on public.foods;
create policy "coach inserts own foods" on public.foods for insert to authenticated
  with check ((select public.is_coach()) and coach_id = (select auth.uid()) and source in ('propio', 'off'));

drop policy if exists "coach updates own foods" on public.foods;
create policy "coach updates own foods" on public.foods for update to authenticated
  using ((select public.is_coach()) and coach_id = (select auth.uid()))
  with check ((select public.is_coach()) and coach_id = (select auth.uid()) and source in ('propio', 'off'));

drop policy if exists "coach deletes own foods" on public.foods;
create policy "coach deletes own foods" on public.foods for delete to authenticated
  using ((select public.is_coach()) and coach_id = (select auth.uid()));

-- El alimento tiene que ser de los que ella puede leer (la subconsulta pasa por la RLS de foods).
drop policy if exists "coach manages own food usage" on public.food_usage;
create policy "coach manages own food usage" on public.food_usage for all to authenticated
  using ((select public.is_coach()) and coach_id = (select auth.uid()))
  with check ((select public.is_coach()) and coach_id = (select auth.uid())
              and exists (select 1 from public.foods f where f.id = food_id));

-- ---------- 4. Apuntar un uso ----------
create or replace function public.register_food_use(p_food uuid, p_grams numeric, p_slot text default '')
returns void
language sql security invoker set search_path = public as $$
  insert into public.food_usage as u (coach_id, food_id, slot, last_grams)
  values (auth.uid(), p_food, coalesce(p_slot, ''), p_grams)
  on conflict (coach_id, food_id, slot) do update
    set last_grams = excluded.last_grams, uses = u.uses + 1, last_used_at = now();
$$;
revoke all on function public.register_food_use(uuid, numeric, text) from public, anon;
grant execute on function public.register_food_use(uuid, numeric, text) to authenticated;

-- ---------- Comprobación ----------
select
  (select count(*) from pg_extension where extname in ('unaccent', 'pg_trgm')) as extensiones,
  (select count(*) from pg_policies where schemaname = 'public' and tablename in ('foods', 'food_usage')) as policies,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.foods'::regclass, 'public.food_usage'::regclass)) as rls_activa,
  (has_table_privilege('anon', 'public.foods', 'select')
    or has_table_privilege('anon', 'public.food_usage', 'select')
    or has_function_privilege('anon', 'public.register_food_use(uuid, numeric, text)', 'execute')) as anon_con_acceso,
  public.food_search_text('Plátano de Canarias, PIÑA') as sin_tildes;
-- Esperado: 2 | 5 | true | false | platano de canarias, pina
