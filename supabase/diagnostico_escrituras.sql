-- ============================================================
-- Diagnóstico de escrituras (NO es una migración).
-- Pega todo en el SQL Editor de Supabase y pulsa Run.
--
-- Hace cada escritura de la app haciéndose pasar por la clienta y por
-- su coach (rol authenticated + su id), con la RLS, los permisos de
-- columna, los triggers y las restricciones reales.
--
-- NO DEJA NADA EN LA BASE:
--  · Cada prueba va en su propia subtransacción que termina SIEMPRE con
--    un error provocado, así que se deshace entera (también los ficheros
--    de Storage, que aquí son solo filas de storage.objects: no se sube
--    ningún archivo). Los textos de prueba llevan la marca __diag__.
--  · Realtime solo emite cambios confirmados: el chat no recibe nada.
--  · `diag` es una tabla TEMPORAL (solo existe en esta conexión, la API
--    no la ve) y se borra sola al terminar (on commit drop).
--  · No se crea ninguna función ni objeto permanente.
--  · Supabase avisa de "operaciones destructivas" porque el script
--    contiene update/delete: son las de la app (p. ej. desmarcar series
--    borra el registro) y se deshacen con su subtransacción.
--  · Comprobación final: compara una huella (md5) de cada tabla antes y
--    después de las pruebas y cuenta los restos con __diag__ (debe ser 0).
--
-- Pruebas "negativas" (marcadas con 'neg'): lo que NO se debe poder hacer
-- (p. ej. que la clienta lea recetas). Dan OK si queda bloqueado (error o
-- 0 filas) y FALLA si se puede.
--
-- Cambia el correo si quieres probar con otra clienta.
-- ============================================================

create temp table diag (
  n serial, quien text, prueba text, resultado text, filas int, codigo text, mensaje text
) on commit drop;

do $$
declare
  correo constant text := 'lara@local.es';
  M constant text := '__diag__';                       -- marca de los datos de prueba
  -- ingrediente con alimento de la base (food_id inventado: es solo una copia)
  ing constant text := '[{"name":"__diag__ pollo","qty":150,"unit":"g","food_id":"00000000-0000-0000-0000-000000000000","kcal100":110,"protein100":23,"fat100":1.5,"carbs100":0}]';
  tablas constant text[] := array[
    'profiles','messages','exercise_logs','habits','habit_logs','water_logs','measurements',
    'progress_photos','check_ins','suggestions','appointments','client_notes','exercises',
    'programs','program_exercises','meal_plans','meals','faqs','recipe_categories','recipes',
    'push_subscriptions','foods','food_usage','shopping_checks',
    'client_billing','payments','client_status_log','push_muted','push_log',
    'nutrition_intake','nutrition_config','nutrition_params','nutrition_calcs','nutrition_targets'];
  cl uuid; co uuid; pe uuid; hoy date := current_date;
  lunes date := date_trunc('week', current_date)::date;
  t jsonb := '[]';                                     -- lista de pruebas
  r jsonb; s text; c int; code text; msg text;
  ep_cl constant text := 'https://push.example.invalid/' || M || '-clienta';   -- endpoints ficticios
  ep_co constant text := 'https://push.example.invalid/' || M || '-coach';
  antes jsonb := '{}'; despues jsonb := '{}'; tb text; h text; cambiadas text[] := '{}';
  restos int;
  plan_cl jsonb; casilla text;                         -- piezas comunes de la lista de la compra (0031)
  cuota jsonb; pago text;                              -- piezas comunes de pagos (0032)
  datos jsonb; entrada jsonb; guardar text; calc text; -- piezas comunes de la calculadora (0035)
  plan_ajeno constant uuid := gen_random_uuid();
begin
  select u.id into cl from auth.users u where lower(u.email) = lower(correo);
  if cl is null then
    insert into diag (quien, prueba, resultado, mensaje)
    values ('-', 'Cuenta', 'FALLA', 'No existe ' || correo || ' en auth.users');
    return;
  end if;
  select p.coach_id into co from profiles p where p.id = cl;

  -- ---------- Datos de la cuenta ----------
  insert into diag (quien, prueba, resultado, mensaje)
  select '-', 'Perfil de la clienta',
    case when p.id is null then 'FALLA' when p.coach_id is null then 'AVISO' else 'OK' end,
    case when p.id is null then 'Sin fila en profiles'
         else format('role=%s, coach_id=%s, onboarded_at=%s', p.role, coalesce(p.coach_id::text, 'NULL'),
                     coalesce(p.onboarded_at::text, 'NULL')) end
  from (select 1) x left join profiles p on p.id = cl;

  insert into diag (quien, prueba, resultado, mensaje)
  select '-', 'Perfil de la coach', case when p.role = 'coach' then 'OK' else 'FALLA' end,
    coalesce(format('id=%s, role=%s', p.id, p.role), 'La clienta no tiene coach_id')
  from (select 1) x left join profiles p on p.id = co;

  insert into diag (quien, prueba, resultado, mensaje)
  select '-', 'Policies de messages', 'INFO',
    string_agg(format('%s [%s] using(%s) check(%s)', policyname, cmd, qual, with_check), ' | ')
  from pg_policies where schemaname = 'public' and tablename = 'messages';

  insert into diag (quien, prueba, resultado, mensaje)
  select '-', 'Permisos de authenticated en messages', 'INFO', string_agg(distinct privilege_type, ', ')
  from information_schema.role_table_grants
  where table_schema = 'public' and table_name = 'messages' and grantee = 'authenticated';

  insert into diag (quien, prueba, resultado, mensaje)
  select '-', 'Triggers en messages', 'INFO', coalesce(string_agg(tgname, ', '), 'ninguno')
  from pg_trigger where tgrelid = 'public.messages'::regclass and not tgisinternal;

  -- avisos push (0024): trigger, pg_net y secretos de Vault (solo si existen, nunca su valor)
  insert into diag (quien, prueba, resultado, mensaje)
  select '-', 'Push: configuración',
    case when trg and net and secretos = 2 then 'OK' when trg and net then 'AVISO' else 'FALLA' end,
    format('trigger messages_push=%s, pg_net=%s, secretos en Vault=%s de 2%s', trg, net, secretos,
           case when secretos < 2 then ' (sin ellos el chat funciona, pero no envía avisos)' else '' end)
  from (select
      exists (select 1 from pg_trigger where tgrelid = 'public.messages'::regclass and tgname = 'messages_push') as trg,
      exists (select 1 from pg_extension where extname = 'pg_net') as net,
      (select count(*) from vault.decrypted_secrets
        where name in ('push_webhook_url', 'push_webhook_secret') and coalesce(decrypted_secret, '') <> '') as secretos) x;

  -- avisos automáticos (0034): los 6 triggers y la tarea diaria de pg_cron
  select count(*) into c from pg_trigger where not tgisinternal and tgfoid = 'public.push_on_event()'::regprocedure;
  s := 'false';
  if to_regclass('cron.job') is not null then
    execute $q$select exists (select 1 from cron.job where jobname = 'nea-avisos-diarios' and active)::text$q$ into s;
  end if;
  insert into diag (quien, prueba, resultado, mensaje)
  values ('-', 'Avisos: configuración', case when c = 6 and s = 'true' then 'OK' when c = 6 then 'AVISO' else 'FALLA' end,
    format('triggers=%s de 6, tarea diaria=%s', c, s));

  -- ejercicio del programa de la clienta (el activo primero)
  select pe2.id into pe from program_exercises pe2 join programs p on p.id = pe2.program_id
   where p.client_id = cl order by p.is_active desc, p.created_at desc limit 1;

  -- ---------- Huella de las tablas ANTES ----------
  foreach tb in array tablas loop
    execute format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) from public.%I x', '|', '', tb) into h;
    antes := antes || jsonb_build_object(tb, h);
  end loop;
  execute $q$select md5(coalesce(string_agg(x::text, '|' order by x::text), ''))
            from storage.objects x where bucket_id in ('chat-media', 'progress-photos', 'recipe-photos', 'avatars')$q$ into h;
  antes := antes || jsonb_build_object('storage.objects', h);

  -- ================= PRUEBAS COMO CLIENTA =================
  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Chat: enviar texto', 's', jsonb_build_array(
    format($q$insert into messages (client_id, sender_id, kind, body) values (%L, %L, 'text', %L)$q$, cl, cl, M)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Chat: subir foto (storage chat-media)', 's', jsonb_build_array(
    format($q$insert into storage.objects (bucket_id, name) values ('chat-media', %L)$q$, cl || '/' || M || '.jpg')));

  if pe is null then
    insert into diag (quien, prueba, resultado, mensaje)
    values ('clienta', 'Series (guardado automático)', 'SIN DATOS', 'La clienta no tiene programa con ejercicios');
  else
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Series: primer ✓ (upsert)', 's', jsonb_build_array(
      format($q$insert into exercise_logs (client_id, program_exercise_id, performed_at, sets, note)
         values (%L, %L, %L, '[{"reps":10,"kg":20,"n":1}]', %L)
         on conflict (client_id, program_exercise_id, performed_at)
         do update set sets = excluded.sets, note = excluded.note$q$, cl, pe, hoy, M)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Series: editar (upsert sobre el existente)', 's', jsonb_build_array(
      format($q$insert into exercise_logs (client_id, program_exercise_id, performed_at, sets, note)
         values (%L, %L, %L, '[{"reps":10,"kg":20,"n":1}]', %L)
         on conflict (client_id, program_exercise_id, performed_at) do nothing$q$, cl, pe, hoy, M),
      format($q$insert into exercise_logs (client_id, program_exercise_id, performed_at, sets, note)
         values (%L, %L, %L, '[{"reps":8,"kg":22.5,"n":1}]', %L)
         on conflict (client_id, program_exercise_id, performed_at)
         do update set sets = excluded.sets, note = excluded.note$q$, cl, pe, hoy, M)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Series: desmarcar todas (borra el registro)', 's', jsonb_build_array(
      format($q$insert into exercise_logs (client_id, program_exercise_id, performed_at, sets, note)
         values (%L, %L, %L, '[{"reps":10,"kg":20,"n":1}]', %L)
         on conflict (client_id, program_exercise_id, performed_at) do nothing$q$, cl, pe, hoy, M),
      format($q$delete from exercise_logs where client_id = %L and program_exercise_id = %L and performed_at = %L$q$, cl, pe, hoy)));
  end if;

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Hábitos: crear y marcar hecho', 's', jsonb_build_array(
    format($q$insert into habits (client_id, title) values (%L, %L)$q$, cl, M),
    format($q$insert into habit_logs (habit_id, logged_on, done)
       select id, %L, true from habits where client_id = %L and title = %L
       on conflict (habit_id, logged_on) do update set done = excluded.done$q$, hoy, cl, M)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Hábitos: archivar', 's', jsonb_build_array(
    format($q$insert into habits (client_id, title) values (%L, %L)$q$, cl, M),
    format($q$update habits set active = false where client_id = %L and title = %L$q$, cl, M)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Agua: vaso (upsert)', 's', jsonb_build_array(
    format($q$insert into water_logs (client_id, logged_on, ml) values (%L, %L, 250)
       on conflict (client_id, logged_on) do update set ml = excluded.ml$q$, cl, hoy)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Agua: cambiar objetivo (profiles)', 's', jsonb_build_array(
    format($q$update profiles set water_goal_ml = 2500 where id = %L$q$, cl)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Medidas (upsert)', 's', jsonb_build_array(
    format($q$insert into measurements (client_id, measured_at, weight_kg, waist_cm, note) values (%L, %L, 60.5, 70, %L)
       on conflict (client_id, measured_at)
       do update set weight_kg = excluded.weight_kg, waist_cm = excluded.waist_cm, note = excluded.note$q$, cl, hoy, M)));

  -- medidas por lado (0019); como en la app, la segunda vez actualiza
  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Medidas izquierda/derecha (0019, upsert)', 's', jsonb_build_array(
    format($q$insert into measurements (client_id, measured_at, neck_cm, chest_cm, biceps_l_cm, biceps_r_cm,
         waist_cm, hip_cm, thigh_l_cm, thigh_r_cm, calf_l_cm, calf_r_cm, note)
       values (%L, %L, 32.5, 90, 29.5, 30.1, 70, 98, 55.2, 55.8, 35.4, 35.6, %L)
       on conflict (client_id, measured_at)
       do update set biceps_l_cm = excluded.biceps_l_cm, biceps_r_cm = excluded.biceps_r_cm,
         thigh_l_cm = excluded.thigh_l_cm, thigh_r_cm = excluded.thigh_r_cm,
         calf_l_cm = excluded.calf_l_cm, calf_r_cm = excluded.calf_r_cm, note = excluded.note$q$, cl, hoy, M)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Fotos: subir (storage progress-photos)', 's', jsonb_build_array(
    format($q$insert into storage.objects (bucket_id, name) values ('progress-photos', %L)$q$, cl || '/' || M || '-front.jpg')));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Fotos: registrar (progress_photos)', 's', jsonb_build_array(
    format($q$insert into progress_photos (client_id, taken_at, angle, storage_path, shared_with_coach)
       values (%L, %L, 'front', %L, false)$q$, cl, hoy, cl || '/' || M || '-front.jpg')));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Check-in semanal (upsert)', 's', jsonb_build_array(
    format($q$insert into check_ins (client_id, week_start, energy, sleep, hunger, stress, training_feel, difficulties, comments)
       values (%L, %L, 4, 3, 3, 2, 4, null, %L)
       on conflict (client_id, week_start) do update set energy = excluded.energy, sleep = excluded.sleep,
         hunger = excluded.hunger, stress = excluded.stress, training_feel = excluded.training_feel,
         difficulties = excluded.difficulties, comments = excluded.comments$q$, cl, lunes, M)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Objetivo (Perfil)', 's', jsonb_build_array(
    format($q$update profiles set goals = %L where id = %L$q$, M, cl)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Bienvenida: Empezar (profiles)', 's', jsonb_build_array(
    format($q$update profiles set goals = %L, water_goal_ml = 2000, onboarded_at = now() where id = %L$q$, M, cl)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Sugerencias: enviar', 's', jsonb_build_array(
    format($q$insert into suggestions (client_id, kind, body, screen) values (%L, 'idea', %L, 'Chat')$q$, cl, M)));

  t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Citas: crear y cancelar', 's', jsonb_build_array(
    format($q$insert into appointments (client_id, created_by, title, kind, starts_at, duration_min,
         updated_at, seen_by_client_at, seen_by_coach_at)
       values (%L, %L, %L, 'presencial', now() + interval '2 days', 60, now(), now(), null)$q$, cl, cl, M),
    format($q$update appointments set status = 'cancelada', updated_at = now(), seen_by_client_at = now(),
         seen_by_coach_at = null where client_id = %L and title = %L$q$, cl, M)));

  -- ================= PRUEBAS COMO COACH =================
  if co is null then
    insert into diag (quien, prueba, resultado, mensaje)
    values ('coach', 'Todas', 'SIN DATOS', 'La clienta no tiene coach_id: no hay coach que probar');
  else
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Chat: responder', 's', jsonb_build_array(
      format($q$insert into messages (client_id, sender_id, kind, body) values (%L, %L, 'text', %L)$q$, cl, co, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Chat: marcar leído',
      'prep', jsonb_build_array(
        format($q$insert into messages (client_id, sender_id, kind, body) values (%L, %L, 'text', %L)$q$, cl, cl, M)),
      's', jsonb_build_array(
        format($q$update messages set read_at = now() where client_id = %L and sender_id = %L and body = %L$q$, cl, cl, M)));

    -- ---------- Avisos push (0024) ----------
    -- Los mensajes de estas pruebas encolan el aviso con pg_net, pero pg_net
    -- solo envía tras el commit: al deshacerse la prueba, no sale nada.
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Chat: el mensaje se guarda aunque falle el aviso',
      'prep', jsonb_build_array($q$select set_config('nea.push_simular_fallo', '1', true)$q$),
      's', jsonb_build_array(
        format($q$insert into messages (client_id, sender_id, kind, body) values (%L, %L, 'text', %L)$q$, cl, cl, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Chat: la coach responde aunque falle el aviso',
      'prep', jsonb_build_array($q$select set_config('nea.push_simular_fallo', '1', true)$q$),
      's', jsonb_build_array(
        format($q$insert into messages (client_id, sender_id, kind, body) values (%L, %L, 'text', %L)$q$, cl, co, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: activa avisos (crea su suscripción, RPC)', 's', jsonb_build_array(
      format($q$select public.save_push_subscription(%L, 'p256dh-diag', 'auth-diag', %L)$q$, ep_cl, M),
      format($q$select 1 from push_subscriptions where endpoint = %L and user_id = %L$q$, ep_cl, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: crea su suscripción (insert directo)', 's', jsonb_build_array(
      format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, cl, ep_cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: desactiva avisos (borra su suscripción)',
      'prep', jsonb_build_array(
        format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, cl, ep_cl)),
      's', jsonb_build_array(
        format($q$delete from push_subscriptions where endpoint = %L$q$, ep_cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Push: la coach activa y desactiva sus avisos', 's', jsonb_build_array(
      format($q$select public.save_push_subscription(%L, 'p256dh-diag', 'auth-diag', %L)$q$, ep_co, M),
      format($q$delete from push_subscriptions where endpoint = %L and user_id = %L$q$, ep_co, co)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: el mismo navegador pasa a la cuenta que activa los avisos',
      'prep', jsonb_build_array(
        format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, co, ep_cl)),
      's', jsonb_build_array(
        format($q$select public.save_push_subscription(%L, 'p256dh-diag', 'auth-diag', %L)$q$, ep_cl, M),
        format($q$select 1 from push_subscriptions where endpoint = %L and user_id = %L$q$, ep_cl, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: la clienta NO lee las suscripciones de otra (su coach)', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, co, ep_co)),
      's', jsonb_build_array(
        format($q$select endpoint, p256dh, auth from push_subscriptions where user_id <> %L$q$, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: la clienta NO borra las suscripciones de otra', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, co, ep_co)),
      's', jsonb_build_array(
        format($q$delete from push_subscriptions where endpoint = %L$q$, ep_co)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: la clienta NO se queda la suscripción de otra (update)', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, co, ep_co)),
      's', jsonb_build_array(
        format($q$update push_subscriptions set user_id = %L where endpoint = %L$q$, cl, ep_co)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Push: la clienta NO crea una suscripción a nombre de otra', 'neg', true, 's', jsonb_build_array(
      format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, co, ep_co)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Push: la coach NO lee las suscripciones de su clienta', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, cl, ep_cl)),
      's', jsonb_build_array(
        format($q$select endpoint, p256dh, auth from push_subscriptions where user_id <> %L$q$, co)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Push: la coach NO borra las suscripciones de su clienta', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into push_subscriptions (user_id, endpoint, p256dh, auth) values (%L, %L, 'k', 'a')$q$, cl, ep_cl)),
      's', jsonb_build_array(
        format($q$delete from push_subscriptions where endpoint = %L$q$, ep_cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Check-ins: responder',
      'prep', jsonb_build_array(
        format($q$insert into check_ins (client_id, week_start, energy) values (%L, %L, 3)
           on conflict (client_id, week_start) do nothing$q$, cl, lunes)),
      's', jsonb_build_array(
        format($q$update check_ins set coach_reply = %L, replied_at = now() where client_id = %L and week_start = %L$q$, M, cl, lunes)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Sugerencias: responder y cambiar estado',
      'prep', jsonb_build_array(
        format($q$insert into suggestions (client_id, kind, body) values (%L, 'idea', %L)$q$, cl, M)),
      's', jsonb_build_array(
        format($q$update suggestions set coach_reply = %L, status = 'leida' where client_id = %L and body = %L$q$, M, cl, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Notas privadas (upsert)', 's', jsonb_build_array(
      format($q$insert into client_notes (client_id, body, updated_at) values (%L, %L, now())
         on conflict (client_id) do update set body = excluded.body, updated_at = excluded.updated_at$q$, cl, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Hábitos de la clienta: crear', 's', jsonb_build_array(
      format($q$insert into habits (client_id, title) values (%L, %L)$q$, cl, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Hábitos de la clienta: renombrar, archivar, reactivar y borrar', 's', jsonb_build_array(
      format($q$insert into habits (client_id, title) values (%L, %L)$q$, cl, M),
      format($q$update habits set title = %L where client_id = %L and title = %L$q$, M || ' (editado)', cl, M),
      format($q$update habits set active = false where client_id = %L and title = %L$q$, cl, M || ' (editado)'),
      format($q$update habits set active = true where client_id = %L and title = %L$q$, cl, M || ' (editado)'),
      format($q$delete from habits where client_id = %L and title = %L$q$, cl, M || ' (editado)')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Citas: crear', 's', jsonb_build_array(
      format($q$insert into appointments (client_id, created_by, title, kind, starts_at, duration_min,
           updated_at, seen_by_client_at, seen_by_coach_at)
         values (%L, %L, %L, 'videollamada', now() + interval '3 days', 45, now(), null, now())$q$, cl, co, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Ejercicios: añadir a la biblioteca', 's', jsonb_build_array(
      format($q$insert into exercises (coach_id, name, muscle_group) values (%L, %L, 'Glúteos')$q$, co, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Programas: crear, añadir ejercicio, ocultar, reordenar, cambiar ejercicio, nota y activar', 's', jsonb_build_array(
      format($q$insert into exercises (coach_id, name, muscle_group) values (%L, %L, 'Glúteos')$q$, co, M),
      format($q$insert into programs (coach_id, client_id, title, weeks, days_per_week) values (%L, %L, %L, 4, 3)$q$, co, cl, M),
      format($q$insert into program_exercises (program_id, exercise_id, week, day, position, set_scheme, set_type, rest_seconds)
         select p.id, e.id, 1, 1, 1, '3x10', 'normal', 90
         from programs p, exercises e where p.title = %L and e.name = %L$q$, M, M),
      format($q$update program_exercises set hidden = true, rest_seconds = 60
         where program_id = (select id from programs where title = %L)$q$, M),
      format($q$update program_exercises set position = 2, coach_notes = 'Baja lento',
           exercise_id = (select id from exercises where name = %L limit 1)
         where program_id = (select id from programs where title = %L)$q$, M, M),
      format($q$select public.set_active_program((select id from programs where title = %L))$q$, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes de comida: crear, añadir comida y semanas', 's', jsonb_build_array(
      format($q$insert into meal_plans (coach_id, client_id, title, kcal_target) values (%L, %L, %L, 1800)$q$, co, cl, M),
      format($q$insert into meals (meal_plan_id, week, day, slot, name, kcal, protein_g, fat_g, carbs_g, ingredients)
         select id, 1, 1, 'desayuno', %L, 300, 20, 10, 30, '["avena 50 g"]' from meal_plans where title = %L$q$, M, M),
      format($q$update meal_plans set weeks = 2, starts_on = current_date where title = %L$q$, M)));

    -- macros con decimales (0018): antes eran int y 6,95 fallaba
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes de comida: macros con decimales (crear y editar comida)', 's', jsonb_build_array(
      format($q$insert into meal_plans (coach_id, client_id, title, kcal_target, protein_g) values (%L, %L, %L, 1850.5, 112.5)$q$, co, cl, M),
      format($q$insert into meals (meal_plan_id, week, day, slot, name, kcal, protein_g, fat_g, carbs_g, ingredients)
         select id, 1, 1, 'Desayuno', %L, 312.4, 19.1, 6.9, 30.5, '["- 20 g pan wasa"]' from meal_plans where title = %L$q$, M, M),
      format($q$update meals set slot = 'Almuerzo', kcal = 298.7, protein_g = 21.3, fat_g = 7.5, carbs_g = 28.2,
           ingredients = '["- 150 g pollo"]', instructions = %L
         where name = %L and meal_plan_id = (select id from meal_plans where title = %L)$q$, M, M, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'FAQs: crear', 's', jsonb_build_array(
      format($q$insert into faqs (coach_id, question, answer, position) values (%L, %L, %L, 99)$q$, co, M, M)));

    -- ---------- Recetas (0020) ----------
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Recetas: crear, renombrar, ordenar y borrar categoría', 's', jsonb_build_array(
      format($q$insert into recipe_categories (coach_id, name, position) values (%L, %L, 98), (%L, %L, 99)$q$, co, M, co, M || ' 2'),
      format($q$update recipe_categories set name = %L where coach_id = %L and name = %L$q$, M || ' 3', co, M || ' 2'),
      format($q$update recipe_categories set position = 97 where coach_id = %L and name = %L$q$, co, M),
      format($q$delete from recipe_categories where coach_id = %L and name = %L$q$, co, M || ' 3')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Recetas: crear (con photo_url), editar, duplicar y borrar; borrar su categoría', 's', jsonb_build_array(
      format($q$insert into recipe_categories (coach_id, name, position) values (%L, %L, 99)$q$, co, M),
      format($q$insert into recipes (coach_id, category_id, name, kcal, protein_g, fat_g, carbs_g, ingredients, instructions, photo_url)
         select %L, id, %L, 310.5, 18, 9.5, 38, '["- 120 g pan", "80 g jamón serrano"]', %L,
                %L from recipe_categories where coach_id = %L and name = %L$q$,
        co, M, M, 'https://x.supabase.co/storage/v1/object/public/recipe-photos/' || co || '/' || M || '.jpg', co, M),
      format($q$update recipes set kcal = 320, photo_url = null where coach_id = %L and name = %L$q$, co, M),
      format($q$insert into recipes (coach_id, category_id, name, kcal, ingredients, photo_url)
         select coach_id, category_id, name || ' (copia)', kcal, ingredients, photo_url from recipes where coach_id = %L and name = %L$q$, co, M),
      format($q$delete from recipe_categories where coach_id = %L and name = %L$q$, co, M),
      format($q$delete from recipes where coach_id = %L and name = %L$q$, co, M || ' (copia)')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Recetas: subir foto (storage recipe-photos, su carpeta)', 's', jsonb_build_array(
      format($q$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$q$, co || '/' || M || '.jpg')));

    -- set_config: las versiones nuevas de Storage solo dejan borrar filas de
    -- storage.objects si lo pide la API (la app borra con la API)
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Recetas: borrar una foto que no usa nadie',
      'prep', jsonb_build_array(
        format($q$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$q$, co || '/' || M || '.jpg')),
      's', jsonb_build_array(
        $q$select set_config('storage.allow_delete_query', 'true', true)$q$,
        format($q$delete from storage.objects where bucket_id = 'recipe-photos' and name = %L$q$, co || '/' || M || '.jpg')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Recetas: NO borrar una foto que usa una comida', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$q$, co || '/' || M || '.jpg'),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M),
        format($q$insert into meals (meal_plan_id, week, day, slot, name, photo_url)
           select id, 1, 1, 'Desayuno', %L, %L from meal_plans where title = %L$q$,
          M, 'https://x.supabase.co/storage/v1/object/public/recipe-photos/' || co || '/' || M || '.jpg', M)),
      's', jsonb_build_array(
        $q$select set_config('storage.allow_delete_query', 'true', true)$q$,
        format($q$delete from storage.objects where bucket_id = 'recipe-photos' and name = %L$q$, co || '/' || M || '.jpg')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes de comida: comida con foto, duplicarla y guardarla como receta', 's', jsonb_build_array(
      format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M),
      format($q$insert into meals (meal_plan_id, week, day, slot, name, kcal, ingredients, photo_url)
         select id, 1, 1, 'Desayuno', %L, 310, '["120 g pan"]', %L from meal_plans where title = %L$q$,
        M, 'https://x.supabase.co/storage/v1/object/public/recipe-photos/' || co || '/' || M || '.jpg', M),
      format($q$insert into meals (meal_plan_id, week, day, slot, name, kcal, ingredients, photo_url)
         select meal_plan_id, week, day, slot, name, kcal, ingredients, photo_url from meals
         where name = %L and meal_plan_id = (select id from meal_plans where title = %L)$q$, M, M),
      format($q$insert into recipes (coach_id, name, kcal, ingredients, photo_url)
         select %L, name, kcal, ingredients, photo_url from meals
         where name = %L and meal_plan_id = (select id from meal_plans where title = %L) limit 1$q$, co, M, M)));

    -- ---------- Ingredientes con alimentos (0030) ----------
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Dieta: comida con alimentos (crear, cambiar gramos, apuntar el uso con su franja)',
      'prep', jsonb_build_array(
        format($q$insert into foods (coach_id, source, name, kcal, protein_g, fat_g, carbs_g) values (%L, 'propio', %L, 110, 23, 1.5, 0)$q$, co, M)),
      's', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, null, %L)$q$, co, M),
        format($q$insert into meals (meal_plan_id, week, day, slot, name, kcal, protein_g, fat_g, carbs_g, ingredients)
           select id, 1, 1, 'Comida', %L, 165, 34.5, 2.3, 0, %L::jsonb from meal_plans where title = %L$q$, M, ing, M),
        format($q$update meals set kcal = 220, protein_g = 46, fat_g = 3, ingredients = jsonb_set(ingredients, '{0,qty}', '200')
           where name = %L and meal_plan_id = (select id from meal_plans where title = %L)$q$, M, M),
        format($q$select public.register_food_use((select id from foods where name = %L), 200, 'Comida')$q$, M),
        format($q$select 1 from food_usage where slot = 'Comida' and last_grams = 200 and food_id = (select id from foods where name = %L)$q$, M),
        -- al duplicar el plan (o cargar una plantilla) los alimentos se copian enteros
        format($q$select public.duplicate_meal_plan((select id from meal_plans where title = %L), null, %L)$q$, M, M || ' (copia)'),
        format($q$select 1 from meals where (ingredients->0->>'qty')::numeric = 200 and ingredients->0 ? 'kcal100'
           and meal_plan_id = (select id from meal_plans where title = %L)$q$, M || ' (copia)')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Recetas: con alimentos y raciones (crear, editar y duplicar)', 's', jsonb_build_array(
      format($q$insert into recipes (coach_id, name, servings, kcal, protein_g, fat_g, carbs_g, ingredients)
         values (%L, %L, 2, 82.5, 17.3, 1.2, 0, %L::jsonb)$q$, co, M, ing),
      format($q$update recipes set servings = 3, kcal = 55 where coach_id = %L and name = %L$q$, co, M),
      format($q$insert into recipes (coach_id, name, servings, kcal, ingredients)
         select coach_id, name || ' (copia)', servings, kcal, ingredients from recipes where coach_id = %L and name = %L$q$, co, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Recetas: NO acepta 0 raciones', 'neg', true, 's', jsonb_build_array(
      format($q$insert into recipes (coach_id, name, servings) values (%L, %L, 0)$q$, co, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Dieta: la clienta NO cambia los alimentos de su plan activo', 'neg', true,
      'prep', jsonb_build_array(
        format($q$update meal_plans set is_active = false where client_id = %L$q$, cl),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M),
        format($q$insert into meals (meal_plan_id, day, slot, name, ingredients) select id, 1, 'Cena', %L, %L::jsonb from meal_plans where title = %L$q$, M, ing, M)),
      's', jsonb_build_array(
        format($q$update meals set ingredients = '[]' where name = %L$q$, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Dieta: la clienta NO añade comidas a su plan activo', 'neg', true,
      'prep', jsonb_build_array(
        format($q$update meal_plans set is_active = false where client_id = %L$q$, cl),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M)),
      's', jsonb_build_array(
        format($q$insert into meals (meal_plan_id, day, slot, name, ingredients) select id, 1, 'Cena', %L, %L::jsonb from meal_plans where title = %L$q$, M, ing, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Recetas: la clienta NO modifica una receta', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into recipes (coach_id, name, ingredients) values (%L, %L, %L::jsonb)$q$, co, M, ing)),
      's', jsonb_build_array(
        format($q$update recipes set ingredients = '[]' where name = %L$q$, M)));

    -- ---------- Plantillas y plan activo (0021) ----------
    -- prep común: una plantilla de la coach con 2 comidas (una con foto)
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes: duplicar un plan con comidas como plantilla (RPC duplicate_meal_plan)',
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title, goal, kcal_target, weeks) values (%L, null, %L, 'definicion', 1500, 2)$q$, co, M),
        format($q$insert into meals (meal_plan_id, week, day, slot, name, photo_url, ingredients, instructions)
           select id, w, 1, 'Desayuno', %L, 'https://x.supabase.co/storage/v1/object/public/recipe-photos/x.jpg', '["120 g pan"]', 'Tostar'
           from meal_plans, generate_series(1, 2) w where title = %L$q$, M, M)),
      's', jsonb_build_array(
        format($q$select public.duplicate_meal_plan((select id from meal_plans where title = %L), null, %L)$q$, M, M || ' (copia)'),
        -- comprobación: la copia es plantilla, no activa, con objetivo y las 2 comidas con su foto
        format($q$select 1 from meal_plans p where p.title = %L and p.client_id is null and not p.is_active
             and p.goal = 'definicion' and p.weeks = 2
             and (select count(*) from meals m where m.meal_plan_id = p.id and m.photo_url is not null and m.instructions = 'Tostar') = 2$q$,
          M || ' (copia)')));

    -- indicaciones (0027): se guardan y se copian al duplicar
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes: indicaciones para la clienta (guardar y duplicar)', 's', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, null, %L)$q$, co, M),
        format($q$update meal_plans set notes = 'Bebe agua' where title = %L$q$, M),
        format($q$select public.duplicate_meal_plan((select id from meal_plans where title = %L), null, %L)$q$, M, M || ' (copia)'),
        format($q$select 1 from meal_plans where title = %L and notes = 'Bebe agua'$q$, M || ' (copia)')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes: asignar plantilla a la clienta sin plan activo (se activa sola)',
      'prep', jsonb_build_array(
        format($q$update meal_plans set is_active = false where client_id = %L$q$, cl),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, null, %L)$q$, co, M),
        format($q$insert into meals (meal_plan_id, day, slot, name) select id, 1, 'Cena', %L from meal_plans where title = %L$q$, M, M)),
      's', jsonb_build_array(
        format($q$select public.duplicate_meal_plan((select id from meal_plans where title = %L), %L, %L)$q$, M, cl, M || ' asignado'),
        format($q$select 1 from meal_plans p where p.title = %L and p.client_id = %L and p.is_active
             and exists (select 1 from meals m where m.meal_plan_id = p.id)$q$, M || ' asignado', cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes: asignar con plan activo (queda en preparación) y activar con la RPC',
      'prep', jsonb_build_array(
        format($q$update meal_plans set is_active = false where client_id = %L$q$, cl),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M || ' activo'),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, null, %L)$q$, co, M)),
      's', jsonb_build_array(
        format($q$select public.duplicate_meal_plan((select id from meal_plans where title = %L), %L, %L)$q$, M, cl, M || ' nuevo'),
        format($q$do $d$ begin
             if (select is_active from meal_plans where title = %L) then raise exception 'La copia no debería estar activa'; end if;
           end $d$ $q$, M || ' nuevo'),
        format($q$select public.set_active_meal_plan((select id from meal_plans where title = %L))$q$, M || ' nuevo'),
        format($q$select 1 where (select count(*) from meal_plans where client_id = %L and is_active) = 1
             and (select is_active from meal_plans where title = %L)$q$, cl, M || ' nuevo')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes: crear plan, cambiar objetivo y borrarlo (comidas en cascada)', 's', jsonb_build_array(
      format($q$insert into meal_plans (coach_id, client_id, title, goal) values (%L, null, %L, 'volumen')$q$, co, M),
      format($q$insert into meals (meal_plan_id, day, slot, name) select id, 1, 'Cena', %L from meal_plans where title = %L$q$, M, M),
      format($q$update meal_plans set goal = 'mantenimiento' where title = %L$q$, M),
      format($q$delete from meal_plans where title = %L$q$, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Planes: una plantilla NO puede estar activa', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, null, %L)$q$, co, M)),
      's', jsonb_build_array(
        format($q$update meal_plans set is_active = true where title = %L$q$, M)));

    -- ---------- Revisiones periódicas (0023) ----------
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Revisiones: la coach cambia la frecuencia de su clienta (RPC)', 's', jsonb_build_array(
      format($q$select public.set_review_frequency(%L, 21)$q$, cl),
      format($q$select 1 from profiles where id = %L and review_every_days = 21$q$, cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Revisiones: la coach ve las revisiones de sus clientas', 's', jsonb_build_array(
      format($q$select 1 from public.review_overview() where client_id = %L$q$, cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Revisiones: NO acepta una frecuencia fuera de 7/14/21/28', 'neg', true, 's', jsonb_build_array(
      format($q$select public.set_review_frequency(%L, 10)$q$, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Revisiones: la clienta lee su frecuencia y su revisión', 's', jsonb_build_array(
      format($q$select review_every_days from profiles where id = %L$q$, cl),
      format($q$select 1 from public.review_overview() where client_id = %L$q$, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Revisiones: la clienta NO cambia su frecuencia (update directo)', 'neg', true, 's', jsonb_build_array(
      format($q$update profiles set review_every_days = 28 where id = %L$q$, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Revisiones: la clienta NO cambia su frecuencia (RPC)', 'neg', true, 's', jsonb_build_array(
      format($q$select public.set_review_frequency(%L, 28)$q$, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Revisiones: la clienta solo ve su propia fila de revisiones', 'neg', true, 's', jsonb_build_array(
      format($q$select 1 from public.review_overview() where client_id <> %L$q$, cl)));

    -- lectura (0022): la clienta solo lee su plan ACTIVO y sus comidas
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Planes: la clienta lee su plan activo y sus comidas',
      'prep', jsonb_build_array(
        format($q$update meal_plans set is_active = false where client_id = %L$q$, cl),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M),
        format($q$insert into meals (meal_plan_id, day, slot, name) select id, 1, 'Cena', %L from meal_plans where title = %L$q$, M, M)),
      's', jsonb_build_array(
        format($q$do $d$ begin
             if not exists (select 1 from meal_plans where title = %L and is_active) then raise exception 'No lee su plan activo'; end if;
           end $d$ $q$, M),
        format($q$select m.id from meals m join meal_plans p on p.id = m.meal_plan_id where p.title = %L$q$, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Planes: la clienta NO lee un plan en preparación ni sus comidas', 'neg', true,
      'prep', jsonb_build_array(
        format($q$update meal_plans set is_active = false where client_id = %L$q$, cl),
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M || ' activo'),
        -- ya tiene uno activo: este queda en preparación (trigger de la 0021)
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M),
        format($q$insert into meals (meal_plan_id, day, slot, name) select id, 1, 'Cena', %L from meal_plans where title = %L$q$, M || ' prep', M)),
      's', jsonb_build_array(
        format($q$select id from meal_plans where title = %L union all select id from meals where name = %L$q$, M, M || ' prep')));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Planes: la clienta NO activa planes (RPC)', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M)),
      's', jsonb_build_array(
        format($q$select public.set_active_meal_plan((select id from meal_plans where title = %L))$q$, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Planes: la clienta NO duplica planes (RPC)', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M)),
      's', jsonb_build_array(
        format($q$select public.duplicate_meal_plan((select id from meal_plans where title = %L), null, %L)$q$, M, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Planes: la clienta NO modifica sus planes (ni is_active)', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M)),
      's', jsonb_build_array(
        format($q$update meal_plans set is_active = true, title = %L where client_id = %L$q$, M || ' x', cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Planes: la clienta NO modifica las comidas de su plan', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M),
        format($q$insert into meals (meal_plan_id, day, slot, name) select id, 1, 'Cena', %L from meal_plans where title = %L$q$, M, M)),
      's', jsonb_build_array(
        format($q$update meals set name = %L where meal_plan_id in (select id from meal_plans where client_id = %L)$q$, M || ' x', cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Planes: la clienta NO borra sus planes', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M)),
      's', jsonb_build_array(
        format($q$delete from meal_plans where client_id = %L$q$, cl)));

    -- lo que la clienta NO debe poder hacer
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Contenido: la clienta NO crea ejercicios', 'neg', true, 's', jsonb_build_array(
      format($q$insert into exercises (coach_id, name, muscle_group) values (%L, %L, 'Core')$q$, cl, M)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Contenido: la clienta NO crea programas', 'neg', true, 's', jsonb_build_array(
      format($q$insert into programs (coach_id, title, is_template) values (%L, %L, true)$q$, cl, M)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Contenido: la clienta NO crea planes de comida', 'neg', true, 's', jsonb_build_array(
      format($q$insert into meal_plans (coach_id, title) values (%L, %L)$q$, cl, M)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Contenido: la clienta NO crea FAQs', 'neg', true, 's', jsonb_build_array(
      format($q$insert into faqs (coach_id, question, answer) values (%L, %L, %L)$q$, cl, M, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Recetas: la clienta NO lee recetas ni categorías', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into recipe_categories (coach_id, name) values (%L, %L)$q$, co, M),
        format($q$insert into recipes (coach_id, name) values (%L, %L)$q$, co, M)),
      's', jsonb_build_array(
        $q$select id from recipes union all select id from recipe_categories$q$));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Recetas: la clienta NO crea recetas', 'neg', true, 's', jsonb_build_array(
      format($q$insert into recipes (coach_id, name) values (%L, %L)$q$, cl, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Recetas: la clienta NO sube a recipe-photos (su carpeta)', 'neg', true, 's', jsonb_build_array(
      format($q$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$q$, cl || '/' || M || '.jpg')));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Recetas: la clienta NO sube a recipe-photos (carpeta de la coach)', 'neg', true, 's', jsonb_build_array(
      format($q$insert into storage.objects (bucket_id, name) values ('recipe-photos', %L)$q$, co || '/' || M || '.jpg')));

    -- ---------- Base de alimentos (0025) ----------
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Alimentos: crear, leer (búsqueda sin tildes), editar y borrar uno propio', 's', jsonb_build_array(
      format($q$insert into foods (coach_id, source, name, brand, kcal, protein_g, fat_g, carbs_g)
         values (%L, 'propio', %L, 'Plátano', 89.5, 1.1, 0.3, 20)$q$, co, M),
      format($q$do $d$ begin
           if not exists (select 1 from foods where name = %L and search_text ilike '%%platano%%') then raise exception 'No lo encuentra'; end if;
         end $d$ $q$, M),
      format($q$update foods set kcal = 90, brand = null where coach_id = %L and name = %L$q$, co, M),
      format($q$delete from foods where coach_id = %L and name = %L$q$, co, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Alimentos: guardar uno de Open Food Facts y usarlo dos veces (RPC register_food_use)', 's', jsonb_build_array(
      format($q$insert into foods (coach_id, source, source_ref, name, kcal, protein_g, fat_g, carbs_g)
         values (%L, 'off', %L, %L, 370, 13.2, 6.7, 59.5)$q$, co, M, M),
      format($q$select public.register_food_use((select id from foods where name = %L), 40)$q$, M),
      format($q$select public.register_food_use((select id from foods where name = %L), 62.5)$q$, M),
      format($q$select 1 from food_usage u join foods f on f.id = u.food_id
         where f.name = %L and u.coach_id = %L and u.uses = 2 and u.last_grams = 62.5$q$, M, co)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Alimentos: la coach lee la base común y borra su historial',
      'prep', jsonb_build_array(
        format($q$insert into foods (coach_id, source, source_ref, name, kcal, protein_g, fat_g, carbs_g) values (null, 'bedca', %L, %L, 1, 0, 0, 0)$q$, M, M)),
      's', jsonb_build_array(
        format($q$select public.register_food_use((select id from foods where name = %L), 100)$q$, M),
        format($q$delete from food_usage where coach_id = %L and food_id = (select id from foods where name = %L)$q$, co, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Alimentos: la coach NO cambia la base común', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into foods (coach_id, source, source_ref, name, kcal, protein_g, fat_g, carbs_g) values (null, 'bedca', %L, %L, 1, 0, 0, 0)$q$, M, M)),
      's', jsonb_build_array(
        format($q$update foods set kcal = 2 where name = %L$q$, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Alimentos: la coach NO añade a la base común', 'neg', true, 's', jsonb_build_array(
      format($q$insert into foods (coach_id, source, name, kcal, protein_g, fat_g, carbs_g) values (null, 'propio', %L, 1, 0, 0, 0)$q$, M)));

    -- la clienta: ni leer ni escribir (ni la base común, ni los de su coach, ni el historial)
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Alimentos: la clienta NO lee alimentos ni historial', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into foods (coach_id, source, source_ref, name, kcal, protein_g, fat_g, carbs_g)
           values (null, 'bedca', %L, %L, 1, 0, 0, 0), (%L, 'propio', null, %L, 1, 0, 0, 0)$q$, M, M || ' 1', co, M),
        format($q$insert into food_usage (coach_id, food_id, last_grams) select %L, id, 50 from foods where name = %L$q$, co, M)),
      's', jsonb_build_array(
        $q$select id from foods union all select food_id from food_usage$q$));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Alimentos: la clienta NO crea alimentos', 'neg', true, 's', jsonb_build_array(
      format($q$insert into foods (coach_id, source, name, kcal, protein_g, fat_g, carbs_g) values (%L, 'propio', %L, 1, 0, 0, 0)$q$, cl, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Alimentos: la clienta NO edita los de su coach', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into foods (coach_id, source, name, kcal, protein_g, fat_g, carbs_g) values (%L, 'propio', %L, 1, 0, 0, 0)$q$, co, M)),
      's', jsonb_build_array('update foods set kcal = 2'));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Alimentos: la clienta NO borra los de su coach', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into foods (coach_id, source, name, kcal, protein_g, fat_g, carbs_g) values (%L, 'propio', %L, 1, 0, 0, 0)$q$, co, M)),
      's', jsonb_build_array(
        format($q$delete from foods where coach_id = %L$q$, co)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Alimentos: la clienta NO apunta usos', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into foods (id, coach_id, source, name, kcal, protein_g, fat_g, carbs_g) values (%L, %L, 'propio', %L, 1, 0, 0, 0)$q$, cl, co, M)),
      's', jsonb_build_array(
        format($q$select public.register_food_use(%L, 50)$q$, cl)));

    -- anon (sin sesión): nada
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Alimentos: sin sesión NO se leen alimentos', 'neg', true, 's', jsonb_build_array(
      'select id from foods'));
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Alimentos: sin sesión NO se lee el historial', 'neg', true, 's', jsonb_build_array(
      'select food_id from food_usage'));
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Alimentos: sin sesión NO se crean alimentos', 'neg', true, 's', jsonb_build_array(
      format($q$insert into foods (coach_id, source, name, kcal, protein_g, fat_g, carbs_g) values (%L, 'propio', %L, 1, 0, 0, 0)$q$, co, M)));
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Alimentos: sin sesión NO se apuntan usos (RPC)', 'neg', true, 's', jsonb_build_array(
      format($q$select public.register_food_use(%L, 50)$q$, co)));

    -- ================= TANDA 13 (0031) =================
    -- ---------- Lista de la compra con casillas ----------
    -- prep común: un plan activo de la clienta
    plan_cl := jsonb_build_array(
      format($q$update meal_plans set is_active = false where client_id = %L$q$, cl),
      format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M));
    casilla := format($q$insert into shopping_checks (client_id, plan_id, week, item_key)
      select %L, id, 1, %L from meal_plans where title = %L$q$, cl, M || '|g', M);

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Compra: marcar (dos veces, upsert), leer, desmarcar y desmarcar todo',
      'prep', plan_cl,
      's', jsonb_build_array(
        casilla || ' on conflict (client_id, plan_id, week, item_key) do update set checked_at = now()',
        casilla || ' on conflict (client_id, plan_id, week, item_key) do update set checked_at = now()',
        format($q$do $d$ begin
             if (select count(*) from shopping_checks where item_key = %L) <> 1 then raise exception 'No lee su casilla'; end if;
           end $d$ $q$, M || '|g'),
        format($q$delete from shopping_checks where item_key = %L$q$, M || '|g'),
        casilla,
        format($q$delete from shopping_checks where client_id = %L and week = 1 and plan_id = (select id from meal_plans where title = %L)$q$, cl, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Compra: la clienta NO marca a nombre de otra', 'neg', true,
      'prep', plan_cl,
      's', jsonb_build_array(
        format($q$insert into shopping_checks (client_id, plan_id, week, item_key) select %L, id, 1, %L from meal_plans where title = %L$q$, co, M, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Compra: la clienta NO marca en un plan que no es suyo', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into meal_plans (id, coach_id, client_id, title) values (%L, %L, null, %L)$q$, plan_ajeno, co, M)),
      's', jsonb_build_array(
        format($q$insert into shopping_checks (client_id, plan_id, week, item_key) values (%L, %L, 1, %L)$q$, cl, plan_ajeno, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Compra: la clienta NO lee las casillas de otra', 'neg', true,
      'prep', plan_cl || jsonb_build_array(
        format($q$insert into shopping_checks (client_id, plan_id, week, item_key) select %L, id, 1, %L from meal_plans where title = %L$q$, co, M, M)),
      's', jsonb_build_array(
        format($q$select 1 from shopping_checks where client_id <> %L$q$, cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Compra: la coach NO lee las casillas de su clienta', 'neg', true,
      'prep', plan_cl || jsonb_build_array(casilla),
      's', jsonb_build_array(
        format($q$select 1 from shopping_checks where client_id = %L$q$, cl)));

    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Compra: sin sesión NO se leen casillas', 'neg', true,
      'prep', plan_cl || jsonb_build_array(casilla),
      's', jsonb_build_array('select 1 from shopping_checks'));

    -- ---------- Notas por apartados ----------
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Notas: la coach guarda un apartado sin perder la nota libre',
      'prep', jsonb_build_array(
        format($q$insert into client_notes (client_id, body) values (%L, %L)
           on conflict (client_id) do update set body = excluded.body$q$, cl, M)),
      's', jsonb_build_array(
        format($q$insert into client_notes (client_id, allergies, updated_at) values (%L, %L, now())
           on conflict (client_id) do update set allergies = excluded.allergies, updated_at = excluded.updated_at$q$, cl, M),
        format($q$update client_notes set disliked_foods = %L, wanted_foods = %L, exercise_prefs = %L where client_id = %L$q$, M, M, M, cl),
        format($q$select 1 from client_notes where client_id = %L and body = %L and allergies = %L and exercise_prefs = %L$q$, cl, M, M, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Notas: la clienta NO lee sus notas ni alergias', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into client_notes (client_id, allergies) values (%L, %L)
           on conflict (client_id) do update set allergies = excluded.allergies$q$, cl, M)),
      's', jsonb_build_array('select allergies, body from client_notes'));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Notas: la clienta NO cambia sus notas', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into client_notes (client_id, allergies) values (%L, %L)
           on conflict (client_id) do update set allergies = excluded.allergies$q$, cl, M)),
      's', jsonb_build_array(
        format($q$update client_notes set allergies = '' where client_id = %L$q$, cl)));

    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Notas: sin sesión NO se leen', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into client_notes (client_id, allergies) values (%L, %L)
           on conflict (client_id) do update set allergies = excluded.allergies$q$, cl, M)),
      's', jsonb_build_array('select 1 from client_notes'));

    -- ---------- Foto de perfil ----------
    -- "on conflict do nothing" sin columnas: storage.objects ya no tiene un único
    -- simple (bucket_id, name), sino índices parciales por versión, y nombrarlas da 42P10.
    -- Si la clienta ya tiene foto, no se inserta otra; el cambio se prueba con un update.
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Foto de perfil: subir (storage avatars) y guardarla en su perfil', 's', jsonb_build_array(
      format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L) on conflict do nothing$q$, cl || '/avatar.jpg'),
      format($q$do $d$ begin
           if not exists (select 1 from storage.objects where bucket_id = 'avatars' and name = %L) then raise exception 'No ve su foto'; end if;
         end $d$ $q$, cl || '/avatar.jpg'),
      format($q$update profiles set avatar_url = %L where id = %L$q$, cl || '/avatar.jpg', cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Foto de perfil: cambiar la suya',
      'prep', jsonb_build_array(
        format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L) on conflict do nothing$q$, cl || '/avatar.jpg')),
      's', jsonb_build_array(
        format($q$update storage.objects set updated_at = now() where bucket_id = 'avatars' and name = %L$q$, cl || '/avatar.jpg')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Foto de perfil: la coach ve la de su clienta',
      'prep', jsonb_build_array(
        format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L) on conflict do nothing$q$, cl || '/avatar.jpg')),
      's', jsonb_build_array(
        format($q$select 1 from storage.objects where bucket_id = 'avatars' and name = %L$q$, cl || '/avatar.jpg')));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Foto de perfil: la coach NO cambia la de su clienta', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L) on conflict do nothing$q$, cl || '/avatar.jpg')),
      's', jsonb_build_array(
        format($q$update storage.objects set updated_at = now() where bucket_id = 'avatars' and name = %L$q$, cl || '/avatar.jpg')));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Foto de perfil: la clienta NO sube a la carpeta de otra', 'neg', true, 's', jsonb_build_array(
      format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L)$q$, co || '/avatar.webp')));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Foto de perfil: la clienta NO sube otros archivos a su carpeta', 'neg', true, 's', jsonb_build_array(
      format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L)$q$, cl || '/' || M || '.jpg')));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Foto de perfil: la clienta NO ve la de otra', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L) on conflict do nothing$q$, co || '/avatar.jpg')),
      's', jsonb_build_array(
        format($q$select 1 from storage.objects where bucket_id = 'avatars' and name not like %L$q$, cl || '/%')));

    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Foto de perfil: sin sesión NO se ve ninguna', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into storage.objects (bucket_id, name) values ('avatars', %L) on conflict do nothing$q$, cl || '/avatar.jpg')),
      's', jsonb_build_array($q$select 1 from storage.objects where bucket_id = 'avatars'$q$));

    -- ---------- Google Meet ----------
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Meet: la coach guarda su enlace fijo y lo lee (RPC)', 's', jsonb_build_array(
      $q$select public.set_meet_url('https://meet.google.com/abc-defg-hij')$q$,
      $q$select 1 where public.coach_meet_url() = 'https://meet.google.com/abc-defg-hij'$q$));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Meet: la coach pone un enlace en una cita', 's', jsonb_build_array(
      format($q$insert into appointments (client_id, created_by, title, kind, starts_at, meet_url)
         values (%L, %L, %L, 'videollamada', now(), 'https://meet.google.com/abc-defg-hij')$q$, cl, co, M),
      format($q$update appointments set meet_url = 'https://meet.google.com/xyz' where title = %L$q$, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Meet: la clienta lee el enlace fijo de su coach (RPC)',
      'prep', jsonb_build_array(
        format($q$update profiles set meet_url = 'https://meet.google.com/abc-defg-hij' where id = %L$q$, co)),
      's', jsonb_build_array(
        $q$select 1 where public.coach_meet_url() = 'https://meet.google.com/abc-defg-hij'$q$));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Meet: la clienta edita una cita sin tocar su enlace',
      'prep', jsonb_build_array(
        format($q$insert into appointments (client_id, created_by, title, kind, starts_at, meet_url)
           values (%L, %L, %L, 'videollamada', now(), 'https://meet.google.com/abc-defg-hij')$q$, cl, co, M)),
      's', jsonb_build_array(
        format($q$update appointments set note = 'x' where title = %L$q$, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Meet: NO acepta un enlace fijo que no sea de Meet', 'neg', true, 's', jsonb_build_array(
      $q$select public.set_meet_url('https://meet.google.com.malo.example/abc')$q$));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Meet: NO acepta en una cita un enlace que no sea de Meet', 'neg', true, 's', jsonb_build_array(
      format($q$insert into appointments (client_id, created_by, title, kind, starts_at, meet_url)
         values (%L, %L, %L, 'videollamada', now(), 'http://meet.google.com/abc')$q$, cl, co, M)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Meet: la clienta NO guarda un enlace fijo (RPC)', 'neg', true, 's', jsonb_build_array(
      $q$select public.set_meet_url('https://meet.google.com/abc')$q$));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Meet: la clienta NO guarda un enlace fijo (update directo)', 'neg', true, 's', jsonb_build_array(
      format($q$update profiles set meet_url = 'https://meet.google.com/abc' where id = %L$q$, cl)));

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Meet: la clienta NO cambia el enlace de una cita', 'neg', true,
      'prep', jsonb_build_array(
        format($q$insert into appointments (client_id, created_by, title, kind, starts_at) values (%L, %L, %L, 'videollamada', now())$q$, cl, co, M)),
      's', jsonb_build_array(
        format($q$update appointments set meet_url = 'https://meet.google.com/abc' where title = %L$q$, M)));

    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Meet: sin sesión NO se lee el enlace (RPC)', 'neg', true, 's', jsonb_build_array(
      'select public.coach_meet_url()'));

    -- ================= PAGOS Y ESTADO (0032) =================
    -- prep común: cuota mensual que renueva el 31 de enero, sin pagos previos
    cuota := jsonb_build_array(
      format($q$delete from payments where client_id = %L$q$, cl),
      format($q$insert into client_billing (client_id, amount, period, starts_on, next_due, note) values (%L, 59.90, 'mensual', '2026-01-31', '2026-01-31', %L)
         on conflict (client_id) do update set amount = 59.90, period = 'mensual', starts_on = '2026-01-31', next_due = '2026-01-31', note = excluded.note$q$, cl, M));
    pago := format($q$insert into payments (client_id, paid_on, amount, method, covers_from, covers_to, note)
      values (%L, '2026-02-01', 59.90, 'bizum', '2026-01-31', '2026-02-27', %L)$q$, cl, M);

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Pagos: guardar la cuota y corregir la próxima renovación', 's', jsonb_build_array(
      format($q$insert into client_billing (client_id, amount, period, starts_on, next_due, method, note) values (%L, 149.95, 'trimestral', '2026-01-31', '2026-01-31', 'transferencia', %L)
         on conflict (client_id) do update set amount = excluded.amount, period = excluded.period, starts_on = excluded.starts_on,
           next_due = excluded.next_due, method = excluded.method, note = excluded.note$q$, cl, M),
      format($q$update client_billing set next_due = '2026-05-02' where client_id = %L$q$, cl),
      format($q$select 1 from client_billing where client_id = %L and amount = 149.95 and next_due = '2026-05-02'$q$, cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Pagos: registrar, editar y borrar mueven la próxima renovación',
      'prep', cuota,
      's', jsonb_build_array(
        pago,
        format($q$do $d$ begin
             if (select next_due from client_billing where client_id = %L) <> '2026-02-28' then raise exception 'Registrar no mueve la renovación'; end if;
           end $d$ $q$, cl),
        format($q$update payments set covers_to = '2026-03-30' where client_id = %L and note = %L$q$, cl, M),
        format($q$do $d$ begin
             if (select next_due from client_billing where client_id = %L) <> '2026-03-31' then raise exception 'Editar no mueve la renovación'; end if;
           end $d$ $q$, cl),
        format($q$delete from payments where client_id = %L and note = %L$q$, cl, M),
        format($q$select 1 from client_billing where client_id = %L and next_due = '2026-01-31'$q$, cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Pagos: un pago antiguo no retrasa la renovación ni editar la nota pisa la corregida a mano',
      'prep', cuota || jsonb_build_array(pago, format($q$update client_billing set next_due = '2026-02-10' where client_id = %L$q$, cl)),
      's', jsonb_build_array(
        format($q$update payments set amount = 60 where client_id = %L and note = %L$q$, cl, M),
        format($q$insert into payments (client_id, paid_on, amount, covers_from, covers_to, note) values (%L, '2025-12-01', 50, '2025-12-01', '2025-12-31', %L)$q$, cl, M),
        format($q$select 1 from client_billing where client_id = %L and next_due = '2026-02-10'$q$, cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Estado: pausar, corregir y borrar un cambio', 's', jsonb_build_array(
      format($q$insert into client_status_log (client_id, status, changed_on, reason) values (%L, 'pausada', %L, %L)$q$, cl, hoy, M),
      format($q$update client_status_log set status = 'finalizada' where client_id = %L and reason = %L$q$, cl, M),
      format($q$delete from client_status_log where client_id = %L and reason = %L$q$, cl, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Pagos: NO acepta importes negativos', 'neg', true, 's', jsonb_build_array(
      format($q$insert into payments (client_id, paid_on, amount, note) values (%L, %L, -5, %L)$q$, cl, hoy, M)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Pagos: la coach NO apunta pagos a quien no es su clienta', 'neg', true, 's', jsonb_build_array(
      format($q$insert into payments (client_id, paid_on, amount, note) values (%L, %L, 5, %L)$q$, co, hoy, M)));

    -- la clienta y anon: ni leer ni escribir en ninguna de las tres
    foreach tb in array array['client_billing', 'payments', 'client_status_log'] loop
      t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', format('Pagos: la clienta NO lee %s', tb), 'neg', true,
        'prep', cuota || jsonb_build_array(pago), 's', jsonb_build_array(format('select 1 from %I', tb)));
      t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', format('Pagos: la clienta NO cambia %s', tb), 'neg', true,
        'prep', cuota || jsonb_build_array(pago), 's', jsonb_build_array(format('update %I set client_id = client_id', tb)));
      t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', format('Pagos: la clienta NO borra en %s', tb), 'neg', true,
        'prep', cuota || jsonb_build_array(pago), 's', jsonb_build_array(format('delete from %I where client_id = %L', tb, cl)));
      t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', format('Pagos: sin sesión NO se lee %s', tb), 'neg', true,
        'prep', cuota || jsonb_build_array(pago), 's', jsonb_build_array(format('select 1 from %I', tb)));
    end loop;

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Pagos: la clienta NO se apunta un pago', 'neg', true, 's', jsonb_build_array(pago));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Pagos: la clienta NO se crea una cuota', 'neg', true,
      'prep', jsonb_build_array(format($q$delete from client_billing where client_id = %L$q$, cl)),
      's', jsonb_build_array(
        format($q$insert into client_billing (client_id, amount, starts_on, note) values (%L, 1, %L, %L)$q$, cl, hoy, M)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Estado: la clienta NO cambia su estado', 'neg', true, 's', jsonb_build_array(
      format($q$insert into client_status_log (client_id, status, changed_on, reason) values (%L, 'activa', %L, %L)$q$, cl, hoy, M)));

    -- ================= FUNCIONES (0033) =================
    -- sin sesión no se ejecuta ninguna SECURITY DEFINER; las de trigger, nadie
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Funciones: sin sesión NO se ejecuta is_coach_of', 'neg', true, 's', jsonb_build_array(
      format('select public.is_coach_of(%L)', cl)));
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Funciones: sin sesión NO se ejecuta is_coach', 'neg', true, 's', jsonb_build_array(
      'select public.is_coach()'));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Funciones: con sesión NO queda ninguna de trigger ejecutable', 'neg', true, 's', jsonb_build_array(
      $q$select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype
          and has_function_privilege('authenticated', p.oid, 'EXECUTE')
          and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')$q$));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Funciones: las de las policies siguen funcionando con sesión', 's', jsonb_build_array(
      format('select 1 where public.is_coach() and public.is_coach_of(%L)', cl)));

    -- ================= AVISOS AUTOMÁTICOS (0034) =================
    -- Como en el chat: lo encolado con pg_net se deshace con la prueba.
    -- Todo se guarda aunque falle el aviso.
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Avisos: el plan se activa aunque falle el aviso',
      'prep', jsonb_build_array(
        $q$select set_config('nea.push_simular_fallo', '1', true)$q$,
        format($q$insert into meal_plans (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M)),
      's', jsonb_build_array(
        format($q$select public.set_active_meal_plan(id) from meal_plans where title = %L$q$, M),
        format($q$select 1 from meal_plans where title = %L and is_active$q$, M)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Avisos: el programa se activa aunque falle el aviso',
      'prep', jsonb_build_array(
        $q$select set_config('nea.push_simular_fallo', '1', true)$q$,
        format($q$insert into programs (coach_id, client_id, title) values (%L, %L, %L)$q$, co, cl, M)),
      's', jsonb_build_array(
        format($q$select public.set_active_program(id) from programs where title = %L$q$, M),
        format($q$select 1 from programs where title = %L and is_active$q$, M)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Avisos: la cita se guarda aunque falle el aviso',
      'prep', jsonb_build_array($q$select set_config('nea.push_simular_fallo', '1', true)$q$),
      's', jsonb_build_array(
        format($q$insert into appointments (client_id, created_by, title, starts_at) values (%L, %L, %L, now() + interval '2 days')$q$, cl, co, M)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Avisos: el check-in se guarda aunque falle el aviso',
      'prep', jsonb_build_array($q$select set_config('nea.push_simular_fallo', '1', true)$q$),
      's', jsonb_build_array(
        format($q$insert into check_ins (client_id, week_start, energy, comments) values (%L, '2000-01-03', 3, %L)$q$, cl, M)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Avisos: la respuesta se guarda aunque falle el aviso',
      'prep', jsonb_build_array(
        $q$select set_config('nea.push_simular_fallo', '1', true)$q$,
        format($q$insert into check_ins (client_id, week_start, energy, comments) values (%L, '2000-01-03', 3, %L)$q$, cl, M)),
      's', jsonb_build_array(
        format($q$update check_ins set coach_reply = %L, replied_at = now() where client_id = %L and week_start = '2000-01-03'$q$, M, cl)));

    -- interruptores
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Avisos: la clienta desactiva y activa un tipo',
      'prep', jsonb_build_array(format('delete from push_muted where user_id = %L', cl)), 's', jsonb_build_array(
      format($q$insert into push_muted (user_id, kind) values (%L, 'dieta')$q$, cl),
      format($q$delete from push_muted where user_id = %L and kind = 'dieta'$q$, cl)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Avisos: la coach desactiva y activa un tipo',
      'prep', jsonb_build_array(format('delete from push_muted where user_id = %L', co)), 's', jsonb_build_array(
      format($q$insert into push_muted (user_id, kind) values (%L, 'cuotas')$q$, co),
      format($q$delete from push_muted where user_id = %L and kind = 'cuotas'$q$, co)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Avisos: la clienta NO cambia los de su coach', 'neg', true, 's', jsonb_build_array(
      format($q$insert into push_muted (user_id, kind) values (%L, 'alta')$q$, co)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Avisos: la coach NO lee los de su clienta', 'neg', true,
      'prep', jsonb_build_array(format($q$insert into push_muted (user_id, kind) values (%L, 'dieta') on conflict do nothing$q$, cl)),
      's', jsonb_build_array(format('select 1 from push_muted where user_id = %L', cl)));
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Avisos: sin sesión NO se leen los interruptores', 'neg', true, 's', jsonb_build_array(
      'select 1 from push_muted'));

    -- piezas del servidor
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Avisos: con sesión NO se lee el registro de enviados', 'neg', true, 's', jsonb_build_array(
      'select 1 from push_log'));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Avisos: con sesión NO se reservan avisos', 'neg', true, 's', jsonb_build_array(
      format($q$select public.push_claim(%L, 'dieta', '', 10)$q$, cl)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Avisos: con sesión NO se lanza el aviso diario', 'neg', true, 's', jsonb_build_array(
      'select public.push_daily(true)'));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Avisos: con sesión NO se llama a las rutas', 'neg', true, 's', jsonb_build_array(
      $q$select public.push_call('evento', '{}')$q$));
    t := t || jsonb_build_object('q', 'servidor', 'rol', 'service_role', 'p', 'Avisos: el servidor reserva uno y no lo repite', 's', jsonb_build_array(
      format($q$select 1 where public.push_claim(%L, 'dieta', %L, 10) is not null$q$, cl, M),
      format($q$select 1 where public.push_claim(%L, 'dieta', %L, 10) is null$q$, cl, M)));
    t := t || jsonb_build_object('q', 'servidor', 'rol', 'service_role', 'p', 'Avisos: el servidor lee lo del aviso diario', 's', jsonb_build_array(
      'select 1 from client_billing', 'select 1 from client_status_log', 'select 1 from push_muted',
      format('select 1 from profiles where id = %L', cl),
      format('select 1 from public.review_overview() where client_id = %L', cl)));

    -- fecha de nacimiento
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Nacimiento: la clienta pone la suya', 's', jsonb_build_array(
      format($q$update profiles set birth_date = '1990-05-17' where id = %L$q$, cl)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Nacimiento: la coach la pone y la quita', 's', jsonb_build_array(
      format($q$select public.set_birth_date(%L, '1990-05-17')$q$, cl),
      format($q$select 1 from profiles where id = %L and birth_date = '1990-05-17'$q$, cl),
      format($q$select public.set_birth_date(%L, null)$q$, cl)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Nacimiento: NO acepta una fecha futura', 'neg', true, 's', jsonb_build_array(
      format($q$update profiles set birth_date = current_date + 2 where id = %L$q$, cl)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Nacimiento: la clienta NO cambia la de otra (RPC)', 'neg', true, 's', jsonb_build_array(
      format($q$select public.set_birth_date(%L, '1990-05-17')$q$, co)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Nacimiento: la coach NO la cambia a quien no es clienta suya', 'neg', true, 's', jsonb_build_array(
      format($q$select public.set_birth_date(%L, '1990-05-17')$q$, co)));

    -- ================= CALCULADORA (0035) =================
    -- Los triggers esperan al final de la transacción: "set constraints all
    -- immediate" los hace saltar dentro de la prueba.
    datos := jsonb_build_array(
      format($q$delete from nutrition_config where coach_id = %L$q$, co),
      format($q$insert into nutrition_config (coach_id) values (%L)$q$, co),
      format($q$delete from nutrition_params where client_id = %L$q$, cl),
      format($q$delete from nutrition_targets where client_id = %L$q$, cl),
      format($q$delete from nutrition_intake where client_id = %L$q$, cl),
      format($q$delete from nutrition_calcs where client_id = %L$q$, cl),
      format($q$delete from measurements where client_id = %L$q$, cl),
      format($q$update profiles set birth_date = (now() at time zone 'Europe/Madrid')::date - interval '30 years' where id = %L$q$, cl));
    entrada := jsonb_build_object('sex', 'mujer', 'height_cm', 165, 'job', 'sentado', 'steps', 6000, 'training_days', 3,
      'session_min', 60, 'intensity', 'moderada', 'goal', 'perdida', 'allergies', M);
    guardar := format($q$select public.save_intake(%L, ((now() at time zone 'Europe/Madrid')::date - interval '30 years')::date, 65, current_date)$q$, entrada);
    calc := 'select 1 from nutrition_calcs where client_id = ' || quote_literal(cl);

    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: la clienta guarda el cuestionario y su primer peso', 'prep', datos, 's', jsonb_build_array(
      guardar, 'set constraints all immediate',
      format('select 1 from nutrition_intake where client_id = %L and allergies = %L', cl, M),
      format('select 1 from measurements where client_id = %L and weight_kg = 65', cl)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: con peso ya registrado, el cuestionario no lo pisa',
      'prep', datos || jsonb_build_array(format($q$insert into measurements (client_id, measured_at, weight_kg) values (%L, current_date, 70)$q$, cl)),
      's', jsonb_build_array(guardar, format('select 1 from measurements where client_id = %L having count(*) = 1 and max(weight_kg) = 70', cl)));

    -- 30 años, 165 cm, 65 kg: TMB 1370,3 × 1,375 = 1884,1; −20 % → 1510; P 130 · G 59 · H 115
    datos := datos || jsonb_build_array(
      format($q$insert into measurements (client_id, measured_at, weight_kg) values (%L, current_date - 1, 65)$q$, cl),
      format($q$insert into nutrition_intake select (jsonb_populate_record(null::nutrition_intake, %L::jsonb
        || '{"disliked_foods":"","wanted_foods":"","exercise_prefs":"","created_at":"2026-01-01","updated_at":"2026-01-01"}')).*$q$, entrada || jsonb_build_object('client_id', cl)),
      'set constraints all immediate');
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: resultado del ejemplo (1510 kcal · 130 · 59 · 115)', 'prep', datos, 's', jsonb_build_array(
      calc || ' and round(bmr) = 1370 and round(tdee) = 1884 and kcal = 1510 and protein_g = 130 and fat_g = 59 and carbs_g = 115'));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: ajustar nivel, % y g/kg recalcula y deja historial', 'prep', datos, 's', jsonb_build_array(
      format($q$insert into nutrition_params (client_id, activity_level, goal, goal_pct, pct_goal, protein_gkg, fat_gkg)
        values (%L, 3, 'recomposicion', -5, 'recomposicion', 2.2, 1)$q$, cl),
      calc || ' having count(*) = 2',
      calc || ' and activity_level = 3 and steps_level = 2 and kcal = 2020 and protein_g = 143 and fat_g = 65 and carbs_g = 216'));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: fuera de rango se queda en el límite', 'prep', datos, 's', jsonb_build_array(
      format($q$insert into nutrition_params (client_id, protein_gkg) values (%L, 9)$q$, cl),
      calc || ' and protein_gkg = 2.2'));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: guardar lo mismo no repite historial (lo mira la coach)', 'prep',
      datos || jsonb_build_array(format($q$update nutrition_intake set updated_at = now() where client_id = %L$q$, cl),
        format($q$do $d$ begin if (select count(*) from nutrition_calcs where client_id = %L) <> 1 then raise exception 'historial repetido'; end if; end $d$ $q$, cl)),
      's', jsonb_build_array('select 1'));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: un peso nuevo recalcula sin tocar lo asignado',
      'prep', datos || jsonb_build_array(
        format($q$insert into nutrition_targets (client_id, kcal, protein_g, fat_g, carbs_g) values (%L, 1600, 130, 60, 135)$q$, cl),
        format($q$insert into measurements (client_id, measured_at, weight_kg) values (%L, current_date, 63)$q$, cl)),
      's', jsonb_build_array(calc || ' having count(*) = 2', calc || ' and weight_kg = 63 and protein_g = 126',
        format('select 1 from nutrition_targets where client_id = %L and kcal = 1600', cl)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: cambiar la configuración recalcula y se restaura', 'prep', datos, 's', jsonb_build_array(
      format($q$update nutrition_config set factor_2 = 1.4 where coach_id = %L$q$, co),
      calc || ' and factor = 1.4', 'select public.reset_nutrition_config()',
      format('select 1 from nutrition_config where coach_id = %L and factor_2 = 1.375', co), calc || ' having count(*) = 3'));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: la coach asigna y cambia la planificación', 'prep', datos, 's', jsonb_build_array(
      format($q$insert into nutrition_targets (client_id, kcal, protein_g, fat_g, carbs_g, source, calc_id)
        select client_id, kcal, protein_g, fat_g, carbs_g, 'calculo', id from nutrition_calcs where client_id = %L$q$, cl),
      format($q$update nutrition_targets set kcal = 1550, source = 'manual' where client_id = %L$q$, cl)));

    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: NO acepta tramos de pasos desordenados', 'neg', true, 'prep', datos, 's', jsonb_build_array(
      format($q$update nutrition_config set steps_1 = 9000 where coach_id = %L$q$, co)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: la coach NO cambia lo que puso la clienta', 'neg', true, 'prep', datos, 's', jsonb_build_array(
      format($q$update nutrition_intake set steps = 1 where client_id = %L$q$, cl)));
    t := t || jsonb_build_object('q', 'coach', 'u', co, 'p', 'Calculadora: la coach NO escribe en el historial', 'neg', true, 'prep', datos, 's', jsonb_build_array(
      format($q$delete from nutrition_calcs where client_id = %L$q$, cl)));
    foreach tb in array array['nutrition_calcs', 'nutrition_params', 'nutrition_targets', 'nutrition_config'] loop
      t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: la clienta NO lee ' || tb, 'neg', true,
        'prep', datos || jsonb_build_array(
          format($q$insert into nutrition_params (client_id) values (%L)$q$, cl),
          format($q$insert into nutrition_targets (client_id, kcal, protein_g, fat_g, carbs_g) values (%L, 1600, 130, 60, 135)$q$, cl)),
        's', jsonb_build_array(format('select 1 from %I', tb)));
    end loop;
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: la clienta NO se asigna una planificación', 'neg', true, 'prep', datos, 's', jsonb_build_array(
      format($q$insert into nutrition_targets (client_id, kcal, protein_g, fat_g, carbs_g) values (%L, 1600, 130, 60, 135)$q$, cl)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: la clienta NO escribe el cuestionario de otra', 'neg', true, 's', jsonb_build_array(
      format($q$insert into nutrition_intake (client_id, sex, height_cm, job, steps, training_days, session_min, intensity, goal)
        values (%L, 'mujer', 165, 'sentado', 6000, 3, 60, 'baja', 'perdida')$q$, co)));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: la clienta NO restaura la configuración', 'neg', true, 's', jsonb_build_array(
      'select public.reset_nutrition_config()'));
    t := t || jsonb_build_object('q', 'clienta', 'u', cl, 'p', 'Calculadora: con sesión NO se lanza el cálculo a mano', 'neg', true, 's', jsonb_build_array(
      format('select public.nutrition_recalc(%L)', cl)));
    t := t || jsonb_build_object('q', 'anon', 'rol', 'anon', 'p', 'Calculadora: sin sesión NO se lee el cuestionario', 'neg', true, 'prep', datos, 's', jsonb_build_array(
      'select 1 from nutrition_intake'));
  end if;

  -- ================= EJECUCIÓN (cada prueba se deshace) =================
  for r in select * from jsonb_array_elements(t) loop
    c := 0;
    begin
      -- preparación como administrador (dentro de la misma subtransacción)
      for s in select jsonb_array_elements_text(coalesce(r->'prep', '[]')) loop execute s; end loop;
      -- a partir de aquí, como la app: rol authenticated con el id de la usuaria
      -- ('rol' = 'anon' en las pruebas sin sesión)
      perform set_config('role', coalesce(r->>'rol', 'authenticated'), true);
      perform set_config('request.jwt.claim.sub', coalesce(r->>'u', ''), true);
      perform set_config('request.jwt.claims',
        json_build_object('sub', r->>'u', 'role', coalesce(r->>'rol', 'authenticated'))::text, true);
      for s in select jsonb_array_elements_text(r->'s') loop
        execute s;
        get diagnostics c = row_count;
      end loop;
      raise exception using errcode = 'P0001', message = 'NEA_OK';  -- deshace la prueba
    exception when others then
      -- aquí la subtransacción ya está deshecha y el rol vuelve a ser el administrador
      get stacked diagnostics code = returned_sqlstate, msg = message_text;
      if coalesce((r->>'neg')::boolean, false) then
        -- prueba negativa: lo correcto es que quede bloqueado
        if msg = 'NEA_OK' then
          insert into diag (quien, prueba, resultado, filas)
          values (r->>'q', r->>'p',
            case when c > 0 then 'FALLA (debería estar bloqueado)' else 'OK (bloqueado: 0 filas)' end, c);
        else
          insert into diag (quien, prueba, resultado, codigo, mensaje)
          values (r->>'q', r->>'p', 'OK (bloqueado)', code, msg);
        end if;
      elsif msg = 'NEA_OK' then
        insert into diag (quien, prueba, resultado, filas)
        values (r->>'q', r->>'p',
          case when c > 0 then 'OK' else 'NO GUARDA (0 filas: la RLS lo descarta sin error)' end, c);
      else
        insert into diag (quien, prueba, resultado, codigo, mensaje)
        values (r->>'q', r->>'p', 'FALLA', code, msg);
      end if;
    end;
  end loop;

  -- ================= COMPROBACIÓN: no queda nada =================
  foreach tb in array tablas loop
    execute format('select md5(coalesce(string_agg(x::text, %L order by x::text), %L)) from public.%I x', '|', '', tb) into h;
    despues := despues || jsonb_build_object(tb, h);
  end loop;
  execute $q$select md5(coalesce(string_agg(x::text, '|' order by x::text), ''))
            from storage.objects x where bucket_id in ('chat-media', 'progress-photos', 'recipe-photos', 'avatars')$q$ into h;
  despues := despues || jsonb_build_object('storage.objects', h);
  select coalesce(array_agg(k), '{}') into cambiadas
    from jsonb_object_keys(antes) k where antes->>k is distinct from despues->>k;

  insert into diag (quien, prueba, resultado, mensaje)
  values ('-', 'Limpieza: huella de las tablas antes y después',
    case when cardinality(cambiadas) = 0 then 'OK' else 'FALLA' end,
    case when cardinality(cambiadas) = 0
         then format('Sin cambios en %s tablas', jsonb_array_length(to_jsonb(tablas)) + 1)
         else 'Han cambiado: ' || array_to_string(cambiadas, ', ') end);

  select (select count(*) from messages where body = M)
       + (select count(*) from habits where title = M)
       + (select count(*) from appointments where title = M)
       + (select count(*) from exercises where name = M)
       + (select count(*) from programs where title = M)
       + (select count(*) from meal_plans where title like M || '%')
       + (select count(*) from meals where name like M || '%')
       + (select count(*) from faqs where question = M)
       + (select count(*) from recipe_categories where name like M || '%')
       + (select count(*) from recipes where name like M || '%')
       + (select count(*) from suggestions where body = M or coach_reply = M)
       + (select count(*) from check_ins where comments = M or coach_reply = M)
       + (select count(*) from client_notes where M in (body, allergies, disliked_foods, wanted_foods, exercise_prefs))
       + (select count(*) from measurements where note = M)
       + (select count(*) from exercise_logs where note = M)
       + (select count(*) from profiles where goals = M)
       + (select count(*) from progress_photos where position(M in storage_path) > 0)
       + (select count(*) from storage.objects where position(M in name) > 0)
       + (select count(*) from push_subscriptions where position(M in endpoint) > 0)
       + (select count(*) from foods where name like M || '%')
       + (select count(*) from shopping_checks where item_key like M || '%')
       + (select count(*) from client_billing where note = M)
       + (select count(*) from payments where note = M)
       + (select count(*) from client_status_log where reason = M)
       + (select count(*) from nutrition_intake where allergies = M)
    into restos;
  insert into diag (quien, prueba, resultado, mensaje)
  values ('-', 'Limpieza: filas con la marca __diag__', case when restos = 0 then 'OK' else 'FALLA' end,
    restos || ' filas');
end $$;

select quien, prueba, resultado, filas, codigo, mensaje from diag order by n;
