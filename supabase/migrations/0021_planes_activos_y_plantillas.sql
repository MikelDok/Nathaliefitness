-- ============================================================
-- 0021 — Plantillas de nutrición y plan de comidas activo.
--
--  · meal_plans.goal: objetivo (volumen | definicion | mantenimiento),
--    opcional. Sirve para filtrar las plantillas.
--  · meal_plans.is_active: como en los programas (0008), como mucho UN
--    plan activo por clienta (índice único parcial) y la clienta solo ve
--    el activo (lo filtra la app; las policies de lectura no cambian).
--    Una plantilla (client_id null) nunca puede estar activa.
--  · Trigger: un plan nuevo de una clienta se activa solo si ella no tiene
--    ninguno activo; si ya tiene uno, queda "en preparación".
--  · Backfill: el plan más reciente de cada clienta queda activo (lo que
--    ve hoy), solo si aún no tiene ninguno activo (re-ejecutable).
--  · RPC set_active_meal_plan(plan): activa uno y desactiva el resto, en
--    una transacción, solo para la coach de esa clienta.
--  · RPC duplicate_meal_plan(plan, clienta | null, título): copia el plan
--    con todas sus comidas (foto, ingredientes, instrucciones) de una vez:
--    o se copia todo o nada. Cambiar el original no toca la copia.
--
-- Re-ejecutable. Ejecutar en el SQL Editor de Supabase DESPUÉS de 0020
-- (usa public.is_coach()).
-- ============================================================

-- ---------- Antes: clientas con plan activo (0 la primera vez) ----------
drop table if exists pg_temp.antes_0021;
create temp table antes_0021 (clientas_con_plan int, clientas_con_plan_activo int);
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'meal_plans' and column_name = 'is_active') then
    execute $q$insert into antes_0021 select
      (select count(distinct client_id) from public.meal_plans where client_id is not null),
      (select count(distinct client_id) from public.meal_plans where is_active)$q$;
  else
    insert into antes_0021 select
      (select count(distinct client_id) from public.meal_plans where client_id is not null), 0;
  end if;
end $$;

-- ---------- 1. Objetivo ----------
alter table public.meal_plans add column if not exists goal text;

do $$
begin
  alter table public.meal_plans add constraint meal_plans_goal_check
    check (goal is null or goal in ('volumen', 'definicion', 'mantenimiento'));
exception
  when duplicate_object then null;  -- ya existía
end $$;

-- ---------- 2. Plan activo ----------
alter table public.meal_plans add column if not exists is_active boolean not null default false;

-- Una plantilla (client_id null) nunca puede estar activa.
alter table public.meal_plans drop constraint if exists meal_plans_active_needs_client;
alter table public.meal_plans add constraint meal_plans_active_needs_client
  check (client_id is not null or not is_active);

-- Como mucho un activo por clienta: lo garantiza la base de datos.
create unique index if not exists meal_plans_one_active_per_client
  on public.meal_plans (client_id) where is_active;

-- ---------- 3. Backfill ----------
-- El más reciente de cada clienta queda activo, para que siga viendo lo
-- mismo que antes (la app mostraba el último creado). Solo a las que aún
-- no tienen ninguno activo: re-ejecutarla no cambia lo que haya elegido
-- Nathalie después.
update public.meal_plans p
   set is_active = true
 where p.client_id is not null
   and not exists (select 1 from public.meal_plans a where a.client_id = p.client_id and a.is_active)
   and p.id = (
     select p2.id from public.meal_plans p2
      where p2.client_id = p.client_id
      order by p2.created_at desc, p2.id desc
      limit 1
   );

-- ---------- 4. Activación automática al crear ----------
-- Un plan nuevo de una clienta se activa solo si ella no tiene ninguno
-- activo. security definer: mira todos sus planes, no solo los que deja
-- ver la RLS. No cambia nada más del plan.
create or replace function public.meal_plan_auto_activate()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.client_id is null then
    new.is_active := false;  -- plantilla: nunca activa
  elsif not new.is_active and not exists (
    select 1 from public.meal_plans where client_id = new.client_id and is_active
  ) then
    new.is_active := true;
  end if;
  return new;
end $$;

drop trigger if exists meal_plans_auto_activate on public.meal_plans;
create trigger meal_plans_auto_activate before insert on public.meal_plans
  for each row execute function public.meal_plan_auto_activate();

-- ---------- 5. Activar un plan (atómico) ----------
-- Mismo patrón que set_active_program (0008): SECURITY INVOKER, así que
-- corre con las policies de quien llama ("coach manages meal_plans":
-- coach_id = auth.uid()). Una clienta no puede activar nada.
create or replace function public.set_active_meal_plan(p_plan_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_client uuid;
begin
  if not public.is_coach() then
    raise exception 'Solo la entrenadora puede activar planes de comida.';
  end if;

  select client_id into v_client
    from meal_plans
   where id = p_plan_id and coach_id = auth.uid();

  if v_client is null then
    raise exception 'Plan no encontrado o es una plantilla (las plantillas no se activan).';
  end if;

  update meal_plans
     set is_active = false
   where client_id = v_client and is_active and id <> p_plan_id;

  update meal_plans
     set is_active = true
   where id = p_plan_id;

  if not found then
    raise exception 'No tienes permiso para activar este plan.';
  end if;
end;
$$;

grant execute on function public.set_active_meal_plan(uuid) to authenticated;

-- ---------- 6. Duplicar / asignar un plan (atómico) ----------
-- Copia el plan (objetivo, objetivos de kcal y macros, nº de semanas) y
-- todas sus comidas. p_client_id null = como plantilla. La fecha de
-- inicio no se copia: es de cada clienta. La copia se activa sola si la
-- clienta no tiene plan activo (trigger de arriba). SECURITY INVOKER: la
-- RLS de la coach se aplica a todo; además se comprueba que el plan es
-- suyo y la clienta también.
create or replace function public.duplicate_meal_plan(p_plan_id uuid, p_client_id uuid, p_title text)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_src meal_plans%rowtype;
  v_new uuid;
begin
  if not public.is_coach() then
    raise exception 'Solo la entrenadora puede copiar planes de comida.';
  end if;

  select * into v_src from meal_plans where id = p_plan_id and coach_id = auth.uid();
  if not found then
    raise exception 'Plan no encontrado.';
  end if;

  if p_client_id is not null and not public.is_coach_of(p_client_id) then
    raise exception 'Esa clienta no es tuya.';
  end if;

  insert into meal_plans (coach_id, client_id, title, goal, kcal_target, protein_g, fat_g, carbs_g, weeks)
  values (auth.uid(), p_client_id,
          coalesce(nullif(btrim(p_title), ''), v_src.title || ' (copia)'),
          v_src.goal, v_src.kcal_target, v_src.protein_g, v_src.fat_g, v_src.carbs_g, v_src.weeks)
  returning id into v_new;

  insert into meals (meal_plan_id, week, day, slot, name, photo_url, prep_minutes,
                     kcal, protein_g, fat_g, carbs_g, ingredients, instructions)
  select v_new, week, day, slot, name, photo_url, prep_minutes,
         kcal, protein_g, fat_g, carbs_g, ingredients, instructions
    from meals
   where meal_plan_id = p_plan_id;

  return v_new;
end;
$$;

grant execute on function public.duplicate_meal_plan(uuid, uuid, text) to authenticated;

-- ---------- Comprobación ----------
-- Esperado: clientas_con_plan_activo_despues = clientas_con_plan,
-- plantillas_activas = 0 y clientas_con_mas_de_un_activo = 0.
select
  a.clientas_con_plan,
  a.clientas_con_plan_activo as clientas_con_plan_activo_antes,
  (select count(distinct client_id) from public.meal_plans where is_active) as clientas_con_plan_activo_despues,
  (select count(*) from public.meal_plans where client_id is null) as plantillas,
  (select count(*) from public.meal_plans where client_id is null and is_active) as plantillas_activas,
  (select count(*) from (select client_id from public.meal_plans where is_active
                          group by client_id having count(*) > 1) x) as clientas_con_mas_de_un_activo
from antes_0021 a;
