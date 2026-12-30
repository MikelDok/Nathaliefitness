-- ============================================================
-- 0034 — Avisos automáticos (amplía los avisos push de la 0024).
--
--   1. profiles.birth_date: la cambia la clienta (Perfil) o su coach (ficha,
--      con la RPC set_birth_date)
--   2. push_muted: tipos de aviso que cada usuaria ha desactivado. Sin
--      filas, todos activados
--   3. push_log: avisos ya enviados, para no repetirlos. Solo lo usa el
--      servidor (service role), con push_claim
--   4. Avisos por evento: triggers → pg_net → /api/push/evento con SOLO el
--      tipo y el id. Si algo falla, lo que lo provoca se guarda igual
--   5. Aviso diario: pg_cron → push_daily → /api/push/diario, a las 9:00 de
--      Madrid. Quién recibe qué lo decide el servidor (src/lib/pushEvents.ts)
--
-- Usa los dos secretos de Vault de la 0024 (push_webhook_url y
-- push_webhook_secret): no hay que crear ninguno. Sin ellos no se envía nada.
--
-- No borra datos ni envía avisos al aplicarla. Re-ejecutable.
-- Ejecutar entera en el SQL Editor DESPUÉS de la 0033.
-- ============================================================

-- ---------- 1. Fecha de nacimiento ----------
alter table public.profiles add column if not exists birth_date date;
alter table public.profiles drop constraint if exists profiles_birth_date_check;
alter table public.profiles add constraint profiles_birth_date_check
  check (birth_date between '1900-01-01' and current_date);

-- la clienta edita la suya ("own profile update"); la coach, con la RPC
grant update (birth_date) on public.profiles to authenticated;

create or replace function public.set_birth_date(p_client_id uuid, p_date date)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_coach() or not public.is_coach_of(p_client_id) then
    raise exception 'Esa clienta no es tuya.';
  end if;
  update public.profiles set birth_date = p_date where id = p_client_id and role = 'client';
  if not found then raise exception 'Clienta no encontrada.'; end if;
end;
$$;
revoke execute on function public.set_birth_date(uuid, date) from public, anon;
grant execute on function public.set_birth_date(uuid, date) to authenticated;

-- ---------- 2. Tipos de aviso desactivados ----------
create table if not exists public.push_muted (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind)
);
alter table public.push_muted drop constraint if exists push_muted_kind_check;
alter table public.push_muted add constraint push_muted_kind_check check (kind in
  ('chat', 'dieta', 'entreno', 'respuesta', 'cita', 'revision', 'cumple', 'checkin', 'alta', 'cuotas'));
alter table public.push_muted enable row level security;
drop policy if exists "own push_muted" on public.push_muted;
create policy "own push_muted" on public.push_muted for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke all on public.push_muted from anon, authenticated;
grant select, insert, delete on public.push_muted to authenticated;
grant select on public.push_muted to service_role;

-- ---------- 3. Avisos enviados (para no repetir) ----------
-- RLS sin policies a propósito: con sesión no se lee ni se escribe.
create table if not exists public.push_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  key        text not null default '',   -- distingue avisos del mismo tipo (p. ej. la clienta)
  created_at timestamptz not null default now()
);
create index if not exists push_log_idx on public.push_log (user_id, kind, key, created_at desc);
alter table public.push_log enable row level security;
revoke all on public.push_log from anon, authenticated;
grant select, insert, delete on public.push_log to service_role;

-- Reserva un aviso: devuelve su id, o null si ya se envió uno igual en los
-- últimos p_minutes. El bloqueo evita que dos llamadas a la vez pasen las dos.
create or replace function public.push_claim(p_user uuid, p_kind text, p_key text, p_minutes int)
returns uuid
language plpgsql set search_path = public as $$
declare v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || p_kind || p_key, 0));
  delete from public.push_log where created_at < now() - interval '30 days';
  if exists (select 1 from public.push_log
              where user_id = p_user and kind = p_kind and key = p_key
                and created_at > now() - make_interval(mins => p_minutes)) then
    return null;
  end if;
  insert into public.push_log (user_id, kind, key) values (p_user, p_kind, p_key) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.push_claim(uuid, text, text, int) from public, anon, authenticated;
grant execute on function public.push_claim(uuid, text, text, int) to service_role;

-- Lo que lee el aviso diario con la service role
grant execute on function public.review_overview() to service_role;
grant select on public.profiles, public.client_billing, public.client_status_log to service_role;

-- ---------- 4. Avisos por evento ----------
-- Encola un POST a otra ruta de la app: el dominio y el secreto salen de los
-- de la 0024 (…/api/push/mensaje → …/api/push/evento).
create or replace function public.push_call(p_route text, p_body jsonb)
returns void
language plpgsql set search_path = public as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url
    from vault.decrypted_secrets where name = 'push_webhook_url' limit 1;
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'push_webhook_secret' limit 1;
  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then return; end if;
  if v_url !~ '/api/push/mensaje/?$' then
    raise exception 'push_webhook_url debe acabar en /api/push/mensaje';
  end if;
  perform net.http_post(
    url := regexp_replace(v_url, '/mensaje/?$', '/' || p_route),
    body := p_body,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 8000);
end;
$$;
revoke execute on function public.push_call(text, jsonb) from public, anon, authenticated;

-- Un solo trigger para todos los eventos; el tipo va como argumento.
create or replace function public.push_on_event()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n jsonb := to_jsonb(new);
  o jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  v_kind text := tg_argv[0];
  v_send boolean;
begin
  begin
    v_send := case v_kind
      -- pasa a estar activo (creado activo o activado); las plantillas nunca lo están
      when 'dieta'     then (n->>'is_active')::boolean and not coalesce((o->>'is_active')::boolean, false)
      when 'entreno'   then (n->>'is_active')::boolean and not coalesce((o->>'is_active')::boolean, false)
      when 'respuesta' then btrim(coalesce(n->>'coach_reply', '')) <> ''
                            and n->>'coach_reply' is distinct from o->>'coach_reply'
      -- las que pide la propia clienta no se le avisan
      when 'cita'      then n->>'created_by' is distinct from n->>'client_id'
      else true end;
    if not coalesce(v_send, false) then return null; end if;

    -- solo para el diagnóstico de escrituras (como en la 0024)
    if current_setting('nea.push_simular_fallo', true) = '1' then
      raise exception 'Fallo simulado del aviso';
    end if;
    perform public.push_call('evento', jsonb_build_object('kind', v_kind, 'id', new.id));
  exception when others then
    -- el aviso nunca impide guardar lo que lo provoca
    raise warning '[push] no se pudo encolar el aviso % de %: %', v_kind, n->>'id', sqlerrm;
  end;
  return null;
end;
$$;
revoke execute on function public.push_on_event() from public, anon, authenticated;

drop trigger if exists meal_plans_push on public.meal_plans;
create trigger meal_plans_push after insert or update of is_active on public.meal_plans
  for each row execute function public.push_on_event('dieta');
drop trigger if exists programs_push on public.programs;
create trigger programs_push after insert or update of is_active on public.programs
  for each row execute function public.push_on_event('entreno');
drop trigger if exists check_ins_push on public.check_ins;
create trigger check_ins_push after insert on public.check_ins
  for each row execute function public.push_on_event('checkin');
drop trigger if exists check_ins_reply_push on public.check_ins;
create trigger check_ins_reply_push after update of coach_reply on public.check_ins
  for each row execute function public.push_on_event('respuesta');
drop trigger if exists appointments_push on public.appointments;
create trigger appointments_push after insert on public.appointments
  for each row execute function public.push_on_event('cita');
drop trigger if exists profiles_push on public.profiles;
create trigger profiles_push after insert on public.profiles
  for each row when (new.role = 'client') execute function public.push_on_event('alta');

-- ---------- 5. Aviso diario ----------
-- pg_cron va en UTC y Madrid cambia de hora: se programa a las 7 y a las 8
-- UTC, y solo sigue la que cae a las 9 en Madrid.
-- Para probarlo ahora: select public.push_daily(true);
create or replace function public.push_daily(p_force boolean default false)
returns boolean
language plpgsql set search_path = public as $$
begin
  if not p_force and extract(hour from now() at time zone 'Europe/Madrid') <> 9 then return false; end if;
  perform public.push_call('diario', '{}'::jsonb);
  return true;
end;
$$;
revoke execute on function public.push_daily(boolean) from public, anon, authenticated;

-- Si pg_cron no se pudiera activar, el resto de la migración queda hecho y
-- la comprobación lo dice (cron = false).
do $$
begin
  create extension if not exists pg_cron with schema pg_catalog;
  -- con el mismo nombre, sustituye a la tarea anterior
  perform cron.schedule('nea-avisos-diarios', '0 7,8 * * *', 'select public.push_daily()');
exception when others then
  raise warning 'pg_cron: %', sqlerrm;
end $$;

-- ---------- Comprobación ----------
drop table if exists pg_temp.comprobacion_0034;
create temp table comprobacion_0034 as select
  (select count(*) from pg_trigger where not tgisinternal and tgfoid = 'public.push_on_event()'::regprocedure) as triggers,
  false as cron,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.push_muted'::regclass, 'public.push_log'::regclass)) as rls,
  has_table_privilege('anon', 'public.push_muted', 'SELECT')
    or has_table_privilege('anon', 'public.push_log', 'SELECT')
    or has_table_privilege('authenticated', 'public.push_log', 'SELECT') as sobra_acceso,
  has_function_privilege('authenticated', 'public.set_birth_date(uuid,date)', 'EXECUTE') as rpc_coach,
  has_function_privilege('authenticated', 'public.push_claim(uuid,text,text,int)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.push_call(text,jsonb)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.push_daily(boolean)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.push_on_event()', 'EXECUTE')
    or has_function_privilege('anon', 'public.set_birth_date(uuid,date)', 'EXECUTE') as sobra_permiso,
  (select count(*) from vault.decrypted_secrets
    where name in ('push_webhook_url', 'push_webhook_secret') and coalesce(decrypted_secret, '') <> '') as secretos;
do $$
begin
  if to_regclass('cron.job') is not null then
    execute $q$update pg_temp.comprobacion_0034 set cron =
      exists (select 1 from cron.job where jobname = 'nea-avisos-diarios' and active)$q$;
  end if;
end $$;
select * from pg_temp.comprobacion_0034;
-- Esperado: triggers 6 | cron true | rls true | sobra_acceso false
--           | rpc_coach true | sobra_permiso false | secretos 2
