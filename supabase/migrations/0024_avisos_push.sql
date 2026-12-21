-- ============================================================
-- 0024 — Notificaciones push del chat (fase 1).
--
--  · push_subscriptions: una fila por dispositivo (endpoint único) con
--    las claves de cifrado del navegador. Varios dispositivos por usuaria.
--    RLS: cada usuaria lee, crea, actualiza y borra SOLO las suyas. La
--    coach NO ve las de sus clientas (no hay is_coach_of aquí) y nadie
--    lee las de otra. El servidor de la app (ruta /api/push/mensaje, con
--    la service role) es lo único que las lee todas.
--  · save_push_subscription(): guarda o actualiza la suscripción del
--    dispositivo. Security definer para un caso concreto: si el mismo
--    navegador estaba suscrito con otra cuenta (p. ej. una prueba como
--    coach y luego como clienta), el endpoint pasa a la usuaria que lo
--    activa ahora; si no, la otra cuenta seguiría recibiendo avisos ahí.
--  · Al insertar en messages, un trigger AFTER INSERT encola con pg_net
--    un POST a la ruta de la app con SOLO el id del mensaje y un secreto
--    compartido. pg_net es asíncrono (se envía tras el commit; si la
--    transacción se deshace, no se envía nada) y todo va dentro de un
--    bloque que atrapa cualquier error: el mensaje se guarda SIEMPRE,
--    falle lo que falle el aviso.
--  · La URL y el secreto NO están aquí: van en Supabase Vault (cifrados)
--    con los nombres push_webhook_url y push_webhook_secret. Sin ellos,
--    el trigger no hace nada (el chat funciona igual, sin avisos).
--
-- Re-ejecutable. Ejecutar en el SQL Editor DESPUÉS de 0023.
-- ============================================================

-- ---------- 0. Extensión pg_net (llamadas HTTP desde la base) ----------
create extension if not exists pg_net with schema extensions;

-- ---------- 1. Suscripciones ----------
create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  endpoint     text not null unique,
  p256dh       text not null,
  auth         text not null,
  user_agent   text,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);

create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "push own select" on public.push_subscriptions;
create policy "push own select" on public.push_subscriptions for select
  using (user_id = auth.uid());

drop policy if exists "push own insert" on public.push_subscriptions;
create policy "push own insert" on public.push_subscriptions for insert
  with check (user_id = auth.uid());

drop policy if exists "push own update" on public.push_subscriptions;
create policy "push own update" on public.push_subscriptions for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "push own delete" on public.push_subscriptions;
create policy "push own delete" on public.push_subscriptions for delete
  using (user_id = auth.uid());

-- anon no toca nada; authenticated, solo lo suyo (RLS).
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

-- ---------- 2. Guardar la suscripción de este dispositivo ----------
create or replace function public.save_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para activar los avisos.';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' or length(p_endpoint) > 1000
     or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'Suscripción no válida.';
  end if;

  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent;
end;
$$;

revoke execute on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- ---------- 3. Trigger: mensaje nuevo → aviso ----------
create or replace function public.push_on_new_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_secret text;
begin
  begin
    -- Solo para el diagnóstico de escrituras: simula un fallo del envío
    -- (lo pone set_config en una transacción que se deshace).
    if current_setting('nea.push_simular_fallo', true) = '1' then
      raise exception 'Fallo simulado del aviso';
    end if;

    select decrypted_secret into v_url
      from vault.decrypted_secrets where name = 'push_webhook_url' limit 1;
    select decrypted_secret into v_secret
      from vault.decrypted_secrets where name = 'push_webhook_secret' limit 1;
    if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
      return new; -- avisos sin configurar: el chat sigue igual
    end if;

    perform net.http_post(
      url := v_url,
      body := jsonb_build_object('message_id', new.id),
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || v_secret),
      timeout_milliseconds := 8000);
  exception when others then
    -- el aviso nunca impide guardar el mensaje
    raise warning '[push] no se pudo encolar el aviso del mensaje %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

revoke execute on function public.push_on_new_message() from public, anon, authenticated;

drop trigger if exists messages_push on public.messages;
create trigger messages_push
  after insert on public.messages
  for each row execute function public.push_on_new_message();

-- ---------- Comprobación ----------
-- Debe salir: rls = true, 4 policies [SELECT/INSERT/UPDATE/DELETE] solo con
-- auth.uid(), anon_puede = false, trigger = true, pg_net = true y, cuando
-- hayas creado los dos secretos en Vault (ver CLAUDE.md), secretos = 2.
select
  (select relrowsecurity from pg_class where oid = 'public.push_subscriptions'::regclass)        as rls,
  (select string_agg(policyname || ' [' || cmd || ']', ', ' order by policyname)
     from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions')         as policies,
  exists (select 1 from information_schema.role_table_grants
           where table_schema = 'public' and table_name = 'push_subscriptions'
             and grantee = 'anon')                                                               as anon_puede,
  exists (select 1 from pg_trigger
           where tgrelid = 'public.messages'::regclass and tgname = 'messages_push')              as trigger,
  exists (select 1 from pg_extension where extname = 'pg_net')                                    as pg_net,
  (select count(*) from vault.decrypted_secrets
    where name in ('push_webhook_url', 'push_webhook_secret')
      and coalesce(decrypted_secret, '') <> '')                                                  as secretos;
