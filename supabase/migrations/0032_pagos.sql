-- ============================================================
-- 0032 — Pagos, ingresos y altas/bajas (solo panel de la coach).
-- La app NO cobra: solo registra lo que apunta la entrenadora.
--
--   1. client_billing: la cuota de cada clienta (una fila por clienta)
--   2. payments: pagos registrados. Un trigger mueve la próxima renovación
--   3. client_status_log: altas, pausas y bajas. El estado actual es el
--      último cambio; no va en profiles porque la clienta lee su fila
--
-- RLS: solo la coach de esa clienta. La clienta y anon, nada.
-- El estado NO cambia el acceso de la clienta a la app.
--
-- No borra datos. Da de alta en el historial a las clientas que ya existen,
-- con la fecha en que se creó su cuenta. Re-ejecutable.
-- Ejecutar entera en el SQL Editor DESPUÉS de la 0031.
-- ============================================================

-- ---------- 1. Cuota ----------
create table if not exists public.client_billing (
  client_id  uuid primary key references public.profiles(id) on delete cascade,
  amount     numeric(8,2) not null check (amount >= 0),
  period     text not null default 'mensual'
             check (period in ('mensual','trimestral','semestral','anual','puntual')),
  starts_on  date not null,
  next_due   date,                    -- null: nada pendiente (p. ej. puntual ya pagada)
  method     text not null default 'bizum' check (method in ('bizum','transferencia','efectivo','otro')),
  note       text,
  updated_at timestamptz not null default now()
);

-- ---------- 2. Pagos ----------
create table if not exists public.payments (
  id          uuid primary key default gen_random_uuid(),
  client_id   uuid not null references public.profiles(id) on delete cascade,
  paid_on     date not null,
  amount      numeric(8,2) not null check (amount > 0),
  method      text not null default 'bizum' check (method in ('bizum','transferencia','efectivo','otro')),
  covers_from date,                   -- periodo que cubre, los dos días incluidos
  covers_to   date,
  note        text,
  created_at  timestamptz not null default now(),
  constraint payments_covers_check check (
    (covers_from is null) = (covers_to is null) and (covers_from is null or covers_to >= covers_from))
);
create index if not exists payments_client_idx on public.payments (client_id, paid_on desc);
create index if not exists payments_paid_idx on public.payments (paid_on);

-- Próxima renovación: el día siguiente a lo cubierto. Nunca retrocede al
-- apuntar pagos antiguos. Al borrar un pago (o cambiar su periodo) se deshace
-- lo que movió, salvo que ella la corrigiera a mano u otro pago cubra lo mismo.
create or replace function public.payments_next_due()
returns trigger
language plpgsql set search_path = public as $$
declare
  b public.client_billing;
  nd date;
begin
  if tg_op = 'UPDATE' and new.covers_from is not distinct from old.covers_from
     and new.covers_to is not distinct from old.covers_to then
    return null;                      -- solo cambia fecha, importe, método o nota
  end if;
  select * into b from public.client_billing
   where client_id = coalesce(new.client_id, old.client_id) for update;
  if not found then return null; end if;
  nd := b.next_due;

  if tg_op <> 'INSERT' then
    if old.covers_to is not null then
      if nd = old.covers_to + 1 and not exists (
           select 1 from public.payments p
            where p.client_id = old.client_id and p.id <> old.id and p.covers_to >= old.covers_to) then
        nd := old.covers_from;
      end if;
    elsif tg_op = 'DELETE' and b.period = 'puntual' and nd is null
          and not exists (select 1 from public.payments p where p.client_id = old.client_id and p.id <> old.id) then
      nd := b.starts_on;              -- la cuota puntual vuelve a estar pendiente
    end if;
  end if;
  if tg_op <> 'DELETE' then
    if b.period = 'puntual' then nd := null;
    elsif new.covers_to is not null then nd := greatest(nd, new.covers_to + 1);
    end if;
  end if;

  update public.client_billing set next_due = nd, updated_at = now()
   where client_id = b.client_id and next_due is distinct from nd;
  return null;
end;
$$;
drop trigger if exists payments_next_due on public.payments;
create trigger payments_next_due after insert or update or delete on public.payments
  for each row execute function public.payments_next_due();

-- ---------- 3. Altas, pausas y bajas ----------
create table if not exists public.client_status_log (
  id         uuid primary key default gen_random_uuid(),
  client_id  uuid not null references public.profiles(id) on delete cascade,
  status     text not null check (status in ('activa','pausada','finalizada')),
  changed_on date not null,
  reason     text,
  created_at timestamptz not null default now()
);
create index if not exists client_status_log_idx on public.client_status_log (client_id, changed_on desc, created_at desc);

-- Alta automática al crear la cuenta. Si algo falla, la cuenta se crea igual.
create or replace function public.log_client_signup()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.client_status_log (client_id, status, changed_on)
  values (new.id, 'activa', (now() at time zone 'Europe/Madrid')::date);
  return null;
exception when others then
  raise warning 'No se pudo registrar el alta: %', sqlerrm;
  return null;
end;
$$;
revoke execute on function public.log_client_signup() from public, anon, authenticated;
drop trigger if exists profiles_log_signup on public.profiles;
create trigger profiles_log_signup after insert on public.profiles
  for each row when (new.role = 'client') execute function public.log_client_signup();

-- Las clientas que ya existen: alta el día en que se creó su cuenta
insert into public.client_status_log (client_id, status, changed_on)
select p.id, 'activa', (p.created_at at time zone 'Europe/Madrid')::date
  from public.profiles p
 where p.role = 'client'
   and not exists (select 1 from public.client_status_log l where l.client_id = p.id);

-- ---------- 4. Permisos ----------
do $$
declare tb text;
begin
  foreach tb in array array['client_billing', 'payments', 'client_status_log'] loop
    execute format('alter table public.%I enable row level security', tb);
    execute format('revoke all on public.%I from anon', tb);
    execute format('grant select, insert, update, delete on public.%I to authenticated', tb);
    execute format('drop policy if exists "coach manages %s" on public.%I', tb, tb);
    execute format('create policy "coach manages %s" on public.%I for all to authenticated
      using (public.is_coach() and public.is_coach_of(client_id))
      with check (public.is_coach() and public.is_coach_of(client_id))', tb, tb);
  end loop;
end $$;

-- ---------- Comprobación ----------
select
  (select count(*) from pg_policies where schemaname = 'public'
     and tablename in ('client_billing', 'payments', 'client_status_log')
     and qual like '%is_coach_of%' and with_check like '%is_coach_of%') as policies,
  (select bool_and(relrowsecurity) from pg_class
    where oid in ('public.client_billing'::regclass, 'public.payments'::regclass, 'public.client_status_log'::regclass)) as rls,
  has_table_privilege('anon', 'public.client_billing', 'SELECT')
    or has_table_privilege('anon', 'public.payments', 'SELECT')
    or has_table_privilege('anon', 'public.client_status_log', 'SELECT') as anon_lee,
  (select count(*) from pg_trigger where tgname in ('payments_next_due', 'profiles_log_signup')) as triggers,
  (select count(*) from public.profiles p where p.role = 'client'
     and not exists (select 1 from public.client_status_log l where l.client_id = p.id)) as clientas_sin_alta;
-- Esperado: 3 | true | false | 2 | 0
