-- ============================================================
-- 0027 — Indicaciones generales del plan de comidas.
--
--  · meal_plans.notes: consejos que valen para todo el plan ("pesa los
--    alimentos", "bebe 2 litros"…). Los escribe la coach (o vienen del PDF
--    importado) y la clienta los lee en Nutrición. Los programas ya tienen
--    su columna notes desde la 0001.
--  · duplicate_meal_plan (0021): igual que antes y además copia notes.
--
-- Las policies no cambian: la columna sigue las de su fila (la coach
-- gestiona sus planes; la clienta solo lee el suyo activo, 0022).
-- Re-ejecutable. Ejecutar en el SQL Editor de Supabase DESPUÉS de 0021.
-- ============================================================

alter table public.meal_plans add column if not exists notes text;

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

  insert into meal_plans (coach_id, client_id, title, goal, kcal_target, protein_g, fat_g, carbs_g, weeks, notes)
  values (auth.uid(), p_client_id,
          coalesce(nullif(btrim(p_title), ''), v_src.title || ' (copia)'),
          v_src.goal, v_src.kcal_target, v_src.protein_g, v_src.fat_g, v_src.carbs_g, v_src.weeks, v_src.notes)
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
-- Esperado: columna_notes = 1 y duplicar_copia_notes = true.
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'meal_plans' and column_name = 'notes') as columna_notes,
  pg_get_functiondef('public.duplicate_meal_plan(uuid, uuid, text)'::regprocedure) like '%v_src.notes%' as duplicar_copia_notes;
