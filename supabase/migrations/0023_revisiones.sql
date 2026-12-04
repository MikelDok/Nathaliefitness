-- ============================================================
-- 0023 — Revisiones periódicas (pesaje, medidas y fotos).
--
--  · profiles.review_every_days: cada cuántos días le toca revisión a
--    cada clienta (7, 14, 21 o 28; 14 por defecto).
--    La clienta la LEE (su propia fila de profiles) pero NO la cambia: la
--    columna NO entra en el "grant update (...)" de profiles (0012/0016),
--    así que un update directo da "permission denied" a cualquiera con el
--    rol authenticated, clienta o coach. Los permisos de columna son por
--    rol de Postgres y coach y clienta comparten authenticated: si se
--    concediera la columna, la clienta podría cambiarse la suya.
--  · La coach la cambia solo con la RPC set_review_frequency (security
--    definer, para poder escribir esa columna), que comprueba que quien
--    llama es coach (is_coach) y que la clienta es suya (is_coach_of), y
--    que el valor es 7, 14, 21 o 28. Solo toca esa columna.
--  · review_overview(): una fila por clienta con su frecuencia y la fecha
--    de su última medición con algún valor (peso o cualquier medida; una
--    fila solo con nota no cuenta). SECURITY INVOKER: corre con la RLS de
--    quien llama, así que la clienta solo ve la suya y la coach las de
--    sus clientas. La próxima fecha y los días de retraso los calcula la
--    app en días locales (src/lib/reviews.ts), porque current_date del
--    servidor va en UTC.
--
-- Re-ejecutable. Ejecutar en el SQL Editor de Supabase DESPUÉS de 0022
-- (usa public.is_coach() de la 0020 e is_coach_of de la 0001).
-- ============================================================

-- ---------- 1. Frecuencia por clienta ----------
alter table public.profiles
  add column if not exists review_every_days int not null default 14;

alter table public.profiles drop constraint if exists profiles_review_every_days_check;
alter table public.profiles add constraint profiles_review_every_days_check
  check (review_every_days in (7, 14, 21, 28));

-- Por si alguna vez se concedió: nadie la actualiza directamente.
revoke update (review_every_days) on public.profiles from authenticated, anon;

-- ---------- 2. La coach cambia la frecuencia de su clienta ----------
create or replace function public.set_review_frequency(p_client_id uuid, p_days int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_coach() then
    raise exception 'Solo la entrenadora puede cambiar la frecuencia de revisión.';
  end if;
  if not public.is_coach_of(p_client_id) then
    raise exception 'Esa clienta no es tuya.';
  end if;
  if p_days is null or p_days not in (7, 14, 21, 28) then
    raise exception 'La frecuencia debe ser 7, 14, 21 o 28 días.';
  end if;

  update public.profiles
     set review_every_days = p_days
   where id = p_client_id and role = 'client';

  if not found then
    raise exception 'Clienta no encontrada.';
  end if;
end;
$$;

revoke execute on function public.set_review_frequency(uuid, int) from public, anon;
grant execute on function public.set_review_frequency(uuid, int) to authenticated;

-- ---------- 3. Estado de revisiones (con la RLS de quien llama) ----------
create or replace function public.review_overview()
returns table (
  client_id uuid,
  full_name text,
  review_every_days int,
  last_review date,
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = public
as $$
  select p.id, p.full_name, p.review_every_days,
         (select max(m.measured_at)
            from public.measurements m
           where m.client_id = p.id
             and num_nonnulls(m.weight_kg, m.neck_cm, m.chest_cm, m.waist_cm, m.hip_cm,
                              m.biceps_l_cm, m.biceps_r_cm, m.thigh_l_cm, m.thigh_r_cm,
                              m.calf_l_cm, m.calf_r_cm,
                              m.arm_cm, m.thigh_cm, m.calf_cm, m.shoulders_cm, m.legs_cm) > 0),
         p.created_at
    from public.profiles p
   where p.role = 'client'
$$;

revoke execute on function public.review_overview() from public, anon;
grant execute on function public.review_overview() to authenticated;

-- ---------- Comprobación ----------
-- Esperado: clientas = clientas_con_14 (todas con el valor por defecto la
-- primera vez), cliente_puede_actualizar = false, rpc_frecuencia y
-- rpc_resumen = true, y una fila de review_overview por clienta (como
-- administradora del SQL Editor las ves todas).
select
  (select count(*) from public.profiles where role = 'client') as clientas,
  (select count(*) from public.profiles where role = 'client' and review_every_days = 14) as clientas_con_14,
  has_column_privilege('authenticated', 'public.profiles', 'review_every_days', 'UPDATE') as cliente_puede_actualizar,
  has_column_privilege('authenticated', 'public.profiles', 'review_every_days', 'SELECT') as se_puede_leer,
  exists (select 1 from pg_proc where proname = 'set_review_frequency') as rpc_frecuencia,
  exists (select 1 from pg_proc where proname = 'review_overview') as rpc_resumen;

select client_id, full_name, review_every_days, last_review
  from public.review_overview()
 order by full_name;
