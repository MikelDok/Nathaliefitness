-- ============================================================
-- 0022 — La clienta solo puede leer su plan de comidas ACTIVO.
--
-- Hasta ahora (0001) la clienta podía leer por la API todos sus planes,
-- también los que Nathalie tiene "en preparación" (0021); la app ya solo
-- pedía el activo (Nutrición, Compra y el diario oculto). Con esto lo
-- garantiza la base de datos:
--  · "client reads own meal_plan": solo su plan con is_active.
--  · "client reads own meals": solo las comidas de su plan activo.
-- Las policies de la coach ("coach manages meal_plans" y "coach manages
-- meals") no cambian. Las plantillas (client_id null) ya no las leía.
--
-- Re-ejecutable. Ejecutar en el SQL Editor de Supabase DESPUÉS de 0021.
-- ============================================================

drop policy if exists "client reads own meal_plan" on public.meal_plans;
create policy "client reads own meal_plan" on public.meal_plans
  for select
  using (client_id = auth.uid() and is_active);

drop policy if exists "client reads own meals" on public.meals;
create policy "client reads own meals" on public.meals
  for select
  using (exists (
    select 1 from public.meal_plans mp
     where mp.id = meal_plan_id
       and mp.client_id = auth.uid()
       and mp.is_active
  ));

-- ---------- Comprobación ----------
-- Esperado: las dos policies con "is_active" en su condición, y las de
-- la coach sin cambios (1 y 1).
select policyname, tablename, cmd, qual
  from pg_policies
 where schemaname = 'public'
   and tablename in ('meal_plans', 'meals')
 order by tablename, policyname;
