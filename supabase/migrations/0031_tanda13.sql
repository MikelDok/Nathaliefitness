-- ============================================================
-- 0031 — Tanda 13:
--   1. Lista de la compra con casillas (shopping_checks)
--   2. Notas de la coach por apartados (client_notes: 4 columnas nuevas)
--   3. Foto de perfil (bucket privado avatars; la ruta va en
--      profiles.avatar_url, que ya existía y la clienta ya puede cambiar)
--   4. Google Meet: enlace fijo de la coach (profiles.meet_url) y uno
--      propio por cita (appointments.meet_url)
--
-- No borra ni cambia datos. Re-ejecutable.
-- Ejecutar entera en el SQL Editor DESPUÉS de la 0030.
-- ============================================================

-- ---------- 1. Casillas de la lista de la compra ----------
-- Una fila por producto MARCADO; desmarcar borra la fila. item_key es el
-- nombre normalizado + la unidad ("pechuga de pollo|g"), sin la cantidad: la
-- marca sobrevive aunque cambien los gramos. Si el producto sale del plan,
-- su fila no molesta (la app la ignora).
create table if not exists public.shopping_checks (
  client_id  uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  plan_id    uuid not null references public.meal_plans(id) on delete cascade,
  week       smallint not null default 1 check (week between 1 and 4),
  item_key   text not null check (length(item_key) between 1 and 300),
  checked_at timestamptz not null default now(),
  primary key (client_id, plan_id, week, item_key)
);
create index if not exists shopping_checks_plan_idx on public.shopping_checks (plan_id);

alter table public.shopping_checks enable row level security;
revoke all on public.shopping_checks from anon;
grant select, insert, update, delete on public.shopping_checks to authenticated;

-- Solo la clienta, lo suyo y en un plan que ella ve (el activo, por la RLS de
-- la 0022). La coach no tiene policy: no lo necesita.
drop policy if exists "client own shopping_checks" on public.shopping_checks;
create policy "client own shopping_checks" on public.shopping_checks for all to authenticated
  using (client_id = auth.uid())
  with check (client_id = auth.uid() and exists (
    select 1 from public.meal_plans mp where mp.id = plan_id and mp.client_id = auth.uid()));

-- ---------- 2. Notas por apartados ----------
-- La nota libre de siempre (body) no se toca. La policy de la 0012 ("coach
-- manages client notes") cubre las columnas nuevas: la clienta no lee nada.
alter table public.client_notes add column if not exists allergies      text not null default '';
alter table public.client_notes add column if not exists disliked_foods text not null default '';
alter table public.client_notes add column if not exists wanted_foods   text not null default '';
alter table public.client_notes add column if not exists exercise_prefs text not null default '';
revoke all on public.client_notes from anon;

-- ---------- 3. Foto de perfil: bucket privado, 2 MB, solo imágenes ----------
-- (repetido en la 0029, para que "reparar Storage" lo incluya)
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

-- ---------- 4. Google Meet ----------
alter table public.profiles add column if not exists meet_url text;
alter table public.profiles drop constraint if exists profiles_meet_url_check;
alter table public.profiles add constraint profiles_meet_url_check
  check (meet_url ~ '^https://meet\.google\.com/[^[:space:]]+$' and length(meet_url) <= 200);

alter table public.appointments add column if not exists meet_url text;
alter table public.appointments drop constraint if exists appointments_meet_url_check;
alter table public.appointments add constraint appointments_meet_url_check
  check (meet_url ~ '^https://meet\.google\.com/[^[:space:]]+$' and length(meet_url) <= 200);

-- El enlace fijo no se cambia con un update directo (clienta y coach comparten
-- el rol authenticated, ver 0023): solo con esta RPC, y solo la coach.
revoke update (meet_url) on public.profiles from authenticated, anon;

create or replace function public.set_meet_url(p_url text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_coach() then
    raise exception 'Solo la entrenadora puede guardar su enlace de Meet.';
  end if;
  update public.profiles set meet_url = nullif(btrim(p_url), '') where id = auth.uid();
end;
$$;
revoke execute on function public.set_meet_url(text) from public, anon;
grant execute on function public.set_meet_url(text) to authenticated;

-- La clienta no lee la fila de su coach en profiles: esta RPC le da solo el
-- enlace fijo. A la coach le devuelve el suyo.
create or replace function public.coach_meet_url()
returns text
language sql stable security definer set search_path = public as $$
  select c.meet_url
    from public.profiles me
    join public.profiles c on c.id = case when me.role = 'coach' then me.id else me.coach_id end
   where me.id = auth.uid() and c.role = 'coach';
$$;
revoke execute on function public.coach_meet_url() from public, anon;
grant execute on function public.coach_meet_url() to authenticated;

-- Las dos partes editan las citas (0011), pero el enlace de Meet lo pone solo
-- la coach. Sin sesión (SQL Editor, service role) no se comprueba.
create or replace function public.appointments_guard_meet_url()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and new.meet_url is distinct from (case when tg_op = 'UPDATE' then old.meet_url end)
     and not public.is_coach_of(new.client_id) then
    raise exception 'Solo la entrenadora puede cambiar el enlace de Meet.';
  end if;
  return new;
end;
$$;
drop trigger if exists appointments_guard_meet_url on public.appointments;
create trigger appointments_guard_meet_url
  before insert or update on public.appointments
  for each row execute function public.appointments_guard_meet_url();

-- ---------- Comprobación ----------
select
  (select count(*) from pg_policies where schemaname = 'public'
     and tablename in ('shopping_checks', 'client_notes')) as policies_tablas,
  (select relrowsecurity from pg_class where oid = 'public.shopping_checks'::regclass) as rls_casillas,
  has_table_privilege('anon', 'public.shopping_checks', 'SELECT') as anon_lee_casillas,
  (select count(*) from information_schema.columns where table_schema = 'public'
     and table_name = 'client_notes'
     and column_name in ('body', 'allergies', 'disliked_foods', 'wanted_foods', 'exercise_prefs')) as columnas_notas,
  (select count(*) from storage.buckets where id = 'avatars' and not public) as bucket_avatars,
  (select count(*) from pg_policies where schemaname = 'storage' and tablename = 'objects'
     and policyname in ('avatar own select', 'avatar own insert', 'avatar own update',
                        'avatar own delete', 'avatar coach select')) as policies_avatars,
  (select count(*) from information_schema.columns where table_schema = 'public'
     and table_name in ('profiles', 'appointments') and column_name = 'meet_url') as columnas_meet,
  has_column_privilege('authenticated', 'public.profiles', 'meet_url', 'UPDATE') as meet_update_directo,
  has_column_privilege('authenticated', 'public.profiles', 'avatar_url', 'UPDATE') as avatar_editable;
-- Esperado: 2 | true | false | 5 | 1 | 5 | 2 | false | true
