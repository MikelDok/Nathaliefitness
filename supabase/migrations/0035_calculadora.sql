-- ============================================================
-- 0035 — Calculadora de necesidades nutricionales y cuestionario inicial.
--
--   1. nutrition_intake: el cuestionario de la clienta (lo escribe ella; su
--      coach lo lee). El peso sale siempre de measurements y la fecha de
--      nacimiento de profiles.birth_date (0034)
--   2. nutrition_config: factores, tramos y porcentajes, una fila por coach.
--      Los valores por defecto son los DEFAULT de las columnas
--   3. nutrition_params: lo que la coach ajusta para una clienta (vacío = lo
--      que salga de sus datos)
--   4. nutrition_calcs: el CÁLCULO AUTOMÁTICO. Una fila cada vez que cambia;
--      la última es la vigente y todas juntas, el historial
--   5. nutrition_targets: la PLANIFICACIÓN ASIGNADA. Solo la cambia la coach
--
-- El cálculo se hace aquí, en la base: lo provoca la clienta (se pesa, cambia
-- sus datos) pero ella no puede leer el resultado. Los triggers esperan al
-- final de la transacción: guardar varias cosas a la vez es un solo cálculo.
-- Si el cálculo fallara, lo que se guarda se guarda igual.
--
-- No borra ni cambia datos. Re-ejecutable (conserva la configuración).
-- Ejecutar entera en el SQL Editor DESPUÉS de la 0034.
-- ============================================================

-- ---------- 1. Cuestionario ----------
create table if not exists public.nutrition_intake (
  client_id      uuid primary key references public.profiles(id) on delete cascade default auth.uid(),
  sex            text not null check (sex in ('mujer', 'hombre')),
  height_cm      numeric(4,1) not null check (height_cm between 100 and 230),
  job            text not null check (job in ('sentado', 'activo', 'fisico')),
  steps          int not null check (steps between 0 and 60000),
  training_days  smallint not null check (training_days between 0 and 7),
  session_min    smallint not null check (session_min between 0 and 300),
  intensity      text not null check (intensity in ('baja', 'moderada', 'alta')),
  goal           text not null check (goal in ('perdida', 'mantenimiento', 'ganancia', 'recomposicion')),
  -- según la clienta: no pisan los apartados de client_notes
  allergies      text not null default '' check (length(allergies) <= 500),
  disliked_foods text not null default '' check (length(disliked_foods) <= 500),
  wanted_foods   text not null default '' check (length(wanted_foods) <= 500),
  exercise_prefs text not null default '' check (length(exercise_prefs) <= 500),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- ---------- 2. Configuración ----------
create table if not exists public.nutrition_config (
  coach_id     uuid primary key references public.profiles(id) on delete cascade default auth.uid(),
  -- TMB = kg·bmr_kg + cm·bmr_cm − edad·bmr_age + bmr_male | bmr_female (Mifflin-St Jeor)
  bmr_kg       numeric(6,3) not null default 10    check (bmr_kg between 0 and 50),
  bmr_cm       numeric(6,3) not null default 6.25  check (bmr_cm between 0 and 50),
  bmr_age      numeric(6,3) not null default 5     check (bmr_age between 0 and 50),
  bmr_male     numeric(6,1) not null default 5     check (bmr_male between -1000 and 1000),
  bmr_female   numeric(6,1) not null default -161  check (bmr_female between -1000 and 1000),
  -- tramos: < steps_1 | hasta steps_2 | hasta steps_3 | más
  steps_1      int not null default 5000,
  steps_2      int not null default 7500,
  steps_3      int not null default 10000,
  factor_1     numeric(5,3) not null default 1.2   check (factor_1 between 1 and 3),
  factor_2     numeric(5,3) not null default 1.375 check (factor_2 between 1 and 3),
  factor_3     numeric(5,3) not null default 1.55  check (factor_3 between 1 and 3),
  factor_4     numeric(5,3) not null default 1.725 check (factor_4 between 1 and 3),
  -- % sobre el GET por objetivo: mínimo, por defecto y máximo
  loss_min     numeric(4,1) not null default -25,
  loss_def     numeric(4,1) not null default -20,
  loss_max     numeric(4,1) not null default -10,
  keep_min     numeric(4,1) not null default -5,
  keep_def     numeric(4,1) not null default 0,
  keep_max     numeric(4,1) not null default 5,
  gain_min     numeric(4,1) not null default 5,
  gain_def     numeric(4,1) not null default 10,
  gain_max     numeric(4,1) not null default 15,
  recomp_min   numeric(4,1) not null default -10,
  recomp_def   numeric(4,1) not null default -7.5,
  recomp_max   numeric(4,1) not null default -5,
  -- g por kg de peso
  protein_min  numeric(4,2) not null default 1.8,
  protein_def  numeric(4,2) not null default 2.0,
  protein_max  numeric(4,2) not null default 2.2,
  fat_min      numeric(4,2) not null default 0.8,
  fat_def      numeric(4,2) not null default 0.9,
  fat_max      numeric(4,2) not null default 1.0,
  carbs_low    int not null default 100 check (carbs_low between 0 and 500), -- por debajo, aviso
  updated_at   timestamptz not null default now(),
  constraint nutrition_config_steps  check (0 < steps_1 and steps_1 < steps_2 and steps_2 < steps_3),
  constraint nutrition_config_goals  check (
    -60 <= loss_min and loss_min <= loss_def and loss_def <= loss_max and loss_max <= 60 and
    -60 <= keep_min and keep_min <= keep_def and keep_def <= keep_max and keep_max <= 60 and
    -60 <= gain_min and gain_min <= gain_def and gain_def <= gain_max and gain_max <= 60 and
    -60 <= recomp_min and recomp_min <= recomp_def and recomp_def <= recomp_max and recomp_max <= 60),
  constraint nutrition_config_macros check (
    0 <= protein_min and protein_min <= protein_def and protein_def <= protein_max and protein_max <= 5 and
    0 <= fat_min and fat_min <= fat_def and fat_def <= fat_max and fat_max <= 5)
);
insert into public.nutrition_config (coach_id)
select id from public.profiles where role = 'coach' on conflict do nothing;

-- ---------- 3. Ajustes de la coach por clienta ----------
create table if not exists public.nutrition_params (
  client_id      uuid primary key references public.profiles(id) on delete cascade,
  activity_level smallint check (activity_level between 1 and 4),
  goal           text check (goal in ('perdida', 'mantenimiento', 'ganancia', 'recomposicion')),
  goal_pct       numeric(4,1),
  pct_goal       text,           -- para qué objetivo eligió ese %: si cambia el objetivo, deja de valer
  protein_gkg    numeric(4,2),
  fat_gkg        numeric(4,2),
  updated_at     timestamptz not null default now(),
  constraint nutrition_params_pct check ((goal_pct is null) = (pct_goal is null))
);

-- ---------- 4. Cálculo automático e historial ----------
create table if not exists public.nutrition_calcs (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null references public.profiles(id) on delete cascade,
  created_at     timestamptz not null default clock_timestamp(),
  -- datos con los que se hizo
  sex text not null, age int not null, height_cm numeric(4,1) not null, weight_kg numeric(5,1) not null,
  steps int not null, job text not null, training_days int not null, session_min int not null, intensity text not null,
  goal text not null, goal_pct numeric(4,1) not null,
  steps_level    smallint not null,   -- nivel que sale de sus pasos
  activity_level smallint not null,   -- nivel usado (el de la coach, si lo cambió)
  factor numeric(5,3) not null, protein_gkg numeric(4,2) not null, fat_gkg numeric(4,2) not null,
  -- resultado
  bmr numeric(6,1) not null, tdee numeric(6,1) not null,
  kcal int not null, protein_g int not null, fat_g int not null,
  carbs_g int not null                -- puede salir negativo: la ficha avisa
);
create index if not exists nutrition_calcs_idx on public.nutrition_calcs (client_id, created_at desc);

-- ---------- 5. Planificación asignada ----------
create table if not exists public.nutrition_targets (
  client_id  uuid primary key references public.profiles(id) on delete cascade,
  kcal       numeric(6,1) not null check (kcal > 0),
  protein_g  numeric(6,1) not null check (protein_g >= 0),
  fat_g      numeric(6,1) not null check (fat_g >= 0),
  carbs_g    numeric(6,1) not null check (carbs_g >= 0),
  source     text not null default 'manual' check (source in ('calculo', 'manual')),
  -- cálculo vigente cuando la decidió o la revisó: si ya hay otro, la ficha avisa
  calc_id    uuid references public.nutrition_calcs(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ---------- 6. Permisos ----------
do $$
declare tb text;
begin
  foreach tb in array array['nutrition_intake', 'nutrition_config', 'nutrition_params', 'nutrition_calcs', 'nutrition_targets'] loop
    execute format('alter table public.%I enable row level security', tb);
    execute format('revoke all on public.%I from anon, authenticated', tb);
  end loop;
end $$;

grant select, insert, update on public.nutrition_intake to authenticated;
drop policy if exists "client own nutrition_intake" on public.nutrition_intake;
create policy "client own nutrition_intake" on public.nutrition_intake for all to authenticated
  using (client_id = auth.uid()) with check (client_id = auth.uid());
drop policy if exists "coach reads nutrition_intake" on public.nutrition_intake;
create policy "coach reads nutrition_intake" on public.nutrition_intake for select to authenticated
  using (public.is_coach() and public.is_coach_of(client_id));

grant select, insert, update, delete on public.nutrition_config to authenticated;
drop policy if exists "coach own nutrition_config" on public.nutrition_config;
create policy "coach own nutrition_config" on public.nutrition_config for all to authenticated
  using (public.is_coach() and coach_id = auth.uid()) with check (public.is_coach() and coach_id = auth.uid());

grant select, insert, update, delete on public.nutrition_params, public.nutrition_targets to authenticated;
drop policy if exists "coach manages nutrition_params" on public.nutrition_params;
create policy "coach manages nutrition_params" on public.nutrition_params for all to authenticated
  using (public.is_coach() and public.is_coach_of(client_id)) with check (public.is_coach() and public.is_coach_of(client_id));
drop policy if exists "coach manages nutrition_targets" on public.nutrition_targets;
create policy "coach manages nutrition_targets" on public.nutrition_targets for all to authenticated
  using (public.is_coach() and public.is_coach_of(client_id)) with check (public.is_coach() and public.is_coach_of(client_id));

-- el historial solo lo escribe la base (nutrition_recalc)
grant select on public.nutrition_calcs to authenticated;
drop policy if exists "coach reads nutrition_calcs" on public.nutrition_calcs;
create policy "coach reads nutrition_calcs" on public.nutrition_calcs for select to authenticated
  using (public.is_coach() and public.is_coach_of(client_id));

-- ---------- 7. El cálculo ----------
-- Guarda una fila solo si cambia algún dato que influye o el resultado. Sin
-- cuestionario, fecha de nacimiento o peso no hay cálculo.
create or replace function public.nutrition_recalc(p_client uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  i public.nutrition_intake;
  g public.nutrition_config;
  a public.nutrition_params;
  o public.nutrition_calcs;   -- el anterior
  n public.nutrition_calcs;   -- el nuevo
  v_coach uuid; v_birth date;
  v_bmr numeric; v_min numeric; v_def numeric; v_max numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('nutrition' || p_client::text, 0));
  select coach_id, birth_date into v_coach, v_birth from public.profiles where id = p_client and role = 'client';
  select * into i from public.nutrition_intake where client_id = p_client;
  select weight_kg into n.weight_kg from public.measurements
   where client_id = p_client and weight_kg > 0 order by measured_at desc limit 1;
  if v_coach is null or v_birth is null or i.client_id is null or n.weight_kg is null then return; end if;

  insert into public.nutrition_config (coach_id) values (v_coach) on conflict do nothing;
  select * into g from public.nutrition_config where coach_id = v_coach;
  select * into a from public.nutrition_params where client_id = p_client;

  n.id := gen_random_uuid(); n.client_id := p_client; n.created_at := clock_timestamp();
  n.sex := i.sex; n.height_cm := i.height_cm; n.steps := i.steps; n.job := i.job;
  n.training_days := i.training_days; n.session_min := i.session_min; n.intensity := i.intensity;
  n.age := extract(year from age((now() at time zone 'Europe/Madrid')::date, v_birth));

  n.steps_level := case when i.steps < g.steps_1 then 1 when i.steps <= g.steps_2 then 2
                        when i.steps <= g.steps_3 then 3 else 4 end;
  n.activity_level := coalesce(a.activity_level, n.steps_level);
  n.factor := (array[g.factor_1, g.factor_2, g.factor_3, g.factor_4])[n.activity_level];

  n.goal := coalesce(a.goal, i.goal);
  if n.goal = 'perdida' then v_min := g.loss_min; v_def := g.loss_def; v_max := g.loss_max;
  elsif n.goal = 'ganancia' then v_min := g.gain_min; v_def := g.gain_def; v_max := g.gain_max;
  elsif n.goal = 'recomposicion' then v_min := g.recomp_min; v_def := g.recomp_def; v_max := g.recomp_max;
  else v_min := g.keep_min; v_def := g.keep_def; v_max := g.keep_max;
  end if;
  -- lo ajustado por la coach, siempre dentro del rango vigente
  n.goal_pct := least(v_max, greatest(v_min, case when a.pct_goal = n.goal then a.goal_pct else v_def end));
  n.protein_gkg := least(g.protein_max, greatest(g.protein_min, coalesce(a.protein_gkg, g.protein_def)));
  n.fat_gkg := least(g.fat_max, greatest(g.fat_min, coalesce(a.fat_gkg, g.fat_def)));

  v_bmr := n.weight_kg * g.bmr_kg + n.height_cm * g.bmr_cm - n.age * g.bmr_age
           + case when n.sex = 'hombre' then g.bmr_male else g.bmr_female end;
  n.bmr := v_bmr;
  n.tdee := v_bmr * n.factor;
  n.kcal := round(v_bmr * n.factor * (1 + n.goal_pct / 100) / 10) * 10;                 -- kcal a 10, gramos a 1
  n.protein_g := round(n.weight_kg * n.protein_gkg);
  n.fat_g := round(n.weight_kg * n.fat_gkg);
  n.carbs_g := round((n.kcal - n.protein_g * 4 - n.fat_g * 9) / 4.0);

  select * into o from public.nutrition_calcs where client_id = p_client order by created_at desc limit 1;
  if (o.sex, o.age, o.height_cm, o.weight_kg, o.goal, o.goal_pct, o.activity_level, o.factor, o.protein_gkg, o.fat_gkg,
      o.bmr, o.kcal, o.protein_g, o.fat_g, o.carbs_g)
     is distinct from
     (n.sex, n.age, n.height_cm, n.weight_kg, n.goal, n.goal_pct, n.activity_level, n.factor, n.protein_gkg, n.fat_gkg,
      n.bmr, n.kcal, n.protein_g, n.fat_g, n.carbs_g) then
    insert into public.nutrition_calcs select n.*;
  else
    -- mismo resultado: la fila vigente se queda con los últimos datos (trabajo, pasos, entreno)
    update public.nutrition_calcs set steps = n.steps, steps_level = n.steps_level, job = n.job,
           training_days = n.training_days, session_min = n.session_min, intensity = n.intensity
     where id = o.id;
  end if;
end;
$$;
revoke execute on function public.nutrition_recalc(uuid) from public, anon, authenticated;

create or replace function public.nutrition_on_change()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  c uuid;
begin
  if tg_table_name = 'nutrition_config' then
    for c in select id from public.profiles where coach_id = (r->>'coach_id')::uuid and role = 'client' loop
      perform public.nutrition_recalc(c);
    end loop;
  else
    perform public.nutrition_recalc(coalesce(r->>'client_id', r->>'id')::uuid);
  end if;
  return null;
exception when others then
  raise warning '[calculadora] %: %', tg_table_name, sqlerrm;  -- nunca impide guardar
  return null;
end;
$$;
revoke execute on function public.nutrition_on_change() from public, anon, authenticated;

drop trigger if exists nutrition_intake_calc on public.nutrition_intake;
create constraint trigger nutrition_intake_calc after insert or update on public.nutrition_intake
  deferrable initially deferred for each row execute function public.nutrition_on_change();
drop trigger if exists nutrition_params_calc on public.nutrition_params;
create constraint trigger nutrition_params_calc after insert or update or delete on public.nutrition_params
  deferrable initially deferred for each row execute function public.nutrition_on_change();
drop trigger if exists nutrition_config_calc on public.nutrition_config;
create constraint trigger nutrition_config_calc after insert or update on public.nutrition_config
  deferrable initially deferred for each row execute function public.nutrition_on_change();
drop trigger if exists measurements_calc on public.measurements;
create constraint trigger measurements_calc after insert or delete or update of weight_kg, measured_at on public.measurements
  deferrable initially deferred for each row execute function public.nutrition_on_change();
drop trigger if exists profiles_calc on public.profiles;
create constraint trigger profiles_calc after update of birth_date on public.profiles
  deferrable initially deferred for each row execute function public.nutrition_on_change();

-- ---------- 8. Guardar el cuestionario ----------
-- Todo o nada, y con la RLS de quien llama (security invoker): cada una, lo
-- suyo. El peso solo crea una medición si aún no hay ninguna con peso.
create or replace function public.save_intake(p jsonb, p_birth date, p_weight numeric, p_day date)
returns void
language plpgsql set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión.'; end if;
  if p_birth is null then raise exception 'Falta la fecha de nacimiento.'; end if;
  update public.profiles set birth_date = p_birth where id = auth.uid();

  if not exists (select 1 from public.measurements where client_id = auth.uid() and weight_kg > 0) then
    if p_weight is null or p_weight not between 30 and 300 then raise exception 'Revisa el peso.'; end if;
    insert into public.measurements (client_id, measured_at, weight_kg)
    values (auth.uid(), least(greatest(p_day, current_date - 1), current_date + 1), p_weight)
    on conflict (client_id, measured_at) do update set weight_kg = excluded.weight_kg;
  end if;

  insert into public.nutrition_intake as t (client_id, sex, height_cm, job, steps, training_days, session_min, intensity, goal,
                                            allergies, disliked_foods, wanted_foods, exercise_prefs)
  select auth.uid(), r.sex, r.height_cm, r.job, r.steps, r.training_days, r.session_min, r.intensity, r.goal,
         coalesce(r.allergies, ''), coalesce(r.disliked_foods, ''), coalesce(r.wanted_foods, ''), coalesce(r.exercise_prefs, '')
    from jsonb_populate_record(null::public.nutrition_intake, p) r
  on conflict (client_id) do update set
    sex = excluded.sex, height_cm = excluded.height_cm, job = excluded.job, steps = excluded.steps,
    training_days = excluded.training_days, session_min = excluded.session_min, intensity = excluded.intensity,
    goal = excluded.goal, allergies = excluded.allergies, disliked_foods = excluded.disliked_foods,
    wanted_foods = excluded.wanted_foods, exercise_prefs = excluded.exercise_prefs, updated_at = now();
end;
$$;
revoke execute on function public.save_intake(jsonb, date, numeric, date) from public, anon;
grant execute on function public.save_intake(jsonb, date, numeric, date) to authenticated;

-- "Restaurar valores por defecto": una fila nueva con los DEFAULT de arriba
create or replace function public.reset_nutrition_config()
returns void
language plpgsql set search_path = public as $$
begin
  if not public.is_coach() then raise exception 'Solo la entrenadora puede cambiar la configuración.'; end if;
  delete from public.nutrition_config where coach_id = auth.uid();
  insert into public.nutrition_config (coach_id) values (auth.uid());
end;
$$;
revoke execute on function public.reset_nutrition_config() from public, anon;
grant execute on function public.reset_nutrition_config() to authenticated;

-- ---------- Comprobación ----------
select
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'
     and relname like 'nutrition\_%' and relrowsecurity) as tablas_con_rls,
  (select count(*) from pg_policies where schemaname = 'public' and tablename like 'nutrition\_%') as policies,
  (select count(*) from pg_trigger where not tgisinternal and tgfoid = 'public.nutrition_on_change()'::regprocedure) as triggers,
  (select count(*) from public.profiles p where p.role = 'coach'
     and not exists (select 1 from public.nutrition_config c where c.coach_id = p.id)) as coaches_sin_configuracion,
  has_table_privilege('anon', 'public.nutrition_intake', 'SELECT')
    or has_table_privilege('anon', 'public.nutrition_calcs', 'SELECT')
    or has_table_privilege('authenticated', 'public.nutrition_calcs', 'INSERT') as sobra_acceso,
  has_function_privilege('authenticated', 'public.nutrition_recalc(uuid)', 'EXECUTE')
    or has_function_privilege('authenticated', 'public.nutrition_on_change()', 'EXECUTE')
    or has_function_privilege('anon', 'public.save_intake(jsonb,date,numeric,date)', 'EXECUTE')
    or has_function_privilege('anon', 'public.reset_nutrition_config()', 'EXECUTE') as sobra_permiso;
-- Esperado: 5 | 6 | 5 | 0 | false | false
