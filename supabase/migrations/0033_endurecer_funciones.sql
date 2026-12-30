-- ============================================================
-- 0033 — Endurecer funciones (avisos del Security Advisor de Supabase).
--
--   1. search_path fijo en is_coach_of y touch_updated_at
--   2. Funciones SECURITY DEFINER de public: nadie sin sesión puede
--      ejecutarlas; con sesión, solo las que usan las policies o la app
--   3. Funciones de trigger: nadie las ejecuta a mano. Los triggers siguen
--      igual: Postgres no mira ese permiso al dispararlos
--
-- No cambia el cuerpo de ninguna función ni toca datos. Re-ejecutable.
-- Ejecutar entera en el SQL Editor DESPUÉS de la 0032.
-- Si se vuelve a ejecutar la 0001, 0013 o 0020, repetir esta (al recrear
-- una función se pierde su search_path).
-- ============================================================

-- ---------- 1. search_path ----------
alter function public.is_coach_of(uuid) set search_path = public;
alter function public.touch_updated_at() set search_path = public;

-- ---------- 2 y 3. Permisos ----------
do $$
declare
  f record;
  -- las únicas SECURITY DEFINER que necesita una sesión iniciada
  permitidas constant text[] := array[
    'is_coach', 'is_coach_of',                 -- policies (e is_coach, /api/alimentos)
    'in_chat_thread', 'recipe_photo_in_use',   -- policies de Storage
    'save_push_subscription',                  -- avisos push
    'set_review_frequency',                    -- revisiones
    'set_birth_date',                          -- cumpleaños (la crea la 0034)
    'set_meet_url', 'coach_meet_url'];         -- Google Meet
begin
  for f in
    select p.oid::regprocedure as firma, p.proname,
           p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype) as es_trigger
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.prokind = 'f'
       and (p.prosecdef or p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype))
       and pg_has_role(p.proowner, 'USAGE')    -- solo las nuestras
       and not exists (select 1 from pg_depend d
                        where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.firma);
    if not f.es_trigger and f.proname = any (permitidas) then
      execute format('grant execute on function %s to authenticated', f.firma);
    end if;
  end loop;
end $$;

-- ---------- Comprobación ----------
-- Todas las SECURITY DEFINER de public y quién puede ejecutarlas.
select p.proname as funcion,
       case when p.prorettype in ('trigger'::regtype, 'event_trigger'::regtype) then 'trigger' else 'función' end as tipo,
       has_function_privilege('anon', p.oid, 'EXECUTE') as sin_sesion,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as con_sesion,
       coalesce(array_to_string(p.proconfig, ', ') like '%search_path=%', false) as search_path_fijo
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prosecdef
 order by 4 desc, 1;
-- Esperado: 13 filas, con sin_sesion = false y search_path_fijo = true en todas.
--   con_sesion = true (8): coach_meet_url, in_chat_thread, is_coach, is_coach_of,
--     recipe_photo_in_use, save_push_subscription, set_meet_url, set_review_frequency
--   con_sesion = false (5, triggers): appointments_guard_meet_url, handle_new_user,
--     log_client_signup, meal_plan_auto_activate, push_on_new_message
-- Si se repite con la 0034 ya aplicada, salen 15: set_birth_date (con_sesion =
--   true) y push_on_event (trigger, false). Con la 0035, 17: nutrition_recalc y
--   nutrition_on_change, las dos con con_sesion = false.
-- Si sale alguna más (p. ej. rls_auto_enable, que crea Supabase), debe tener
-- sin_sesion = false y con_sesion = false.
