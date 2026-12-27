-- ============================================================
-- 0028 — Solo una entrenadora crea y gestiona contenido.
-- Hasta ahora bastaba con coach_id = auth.uid(): una clienta podía crear
-- programas, planes, ejercicios, leads o FAQs a su propio nombre (nunca
-- tocar los de su coach). Se añade is_coach() (0020), como en recetas.
-- Las clientas siguen leyendo lo mismo: sus policies no cambian.
-- Ejecutar en SQL Editor DESPUÉS de la 0027. Se puede repetir. No borra datos.
-- ============================================================

drop policy if exists "coach leads" on public.leads;
create policy "coach leads" on public.leads for all to authenticated
  using (coach_id = auth.uid() and public.is_coach())
  with check (coach_id = auth.uid() and public.is_coach());

drop policy if exists "coach manages exercises" on public.exercises;
create policy "coach manages exercises" on public.exercises for all to authenticated
  using (coach_id = auth.uid() and public.is_coach())
  with check (coach_id = auth.uid() and public.is_coach());

drop policy if exists "coach manages programs" on public.programs;
create policy "coach manages programs" on public.programs for all to authenticated
  using (coach_id = auth.uid() and public.is_coach())
  with check (coach_id = auth.uid() and public.is_coach());

drop policy if exists "coach manages program_exercises" on public.program_exercises;
create policy "coach manages program_exercises" on public.program_exercises for all to authenticated
  using (public.is_coach() and exists (
    select 1 from public.programs pr where pr.id = program_id and pr.coach_id = auth.uid()))
  with check (public.is_coach() and exists (
    select 1 from public.programs pr where pr.id = program_id and pr.coach_id = auth.uid()));

drop policy if exists "coach manages meal_plans" on public.meal_plans;
create policy "coach manages meal_plans" on public.meal_plans for all to authenticated
  using (coach_id = auth.uid() and public.is_coach())
  with check (coach_id = auth.uid() and public.is_coach());

drop policy if exists "coach manages meals" on public.meals;
create policy "coach manages meals" on public.meals for all to authenticated
  using (public.is_coach() and exists (
    select 1 from public.meal_plans mp where mp.id = meal_plan_id and mp.coach_id = auth.uid()))
  with check (public.is_coach() and exists (
    select 1 from public.meal_plans mp where mp.id = meal_plan_id and mp.coach_id = auth.uid()));

drop policy if exists "coach manages faqs" on public.faqs;
create policy "coach manages faqs" on public.faqs for all to authenticated
  using (coach_id = auth.uid() and public.is_coach())
  with check (coach_id = auth.uid() and public.is_coach());

-- Comprobación: debe salir 7.
select count(*) as permisos_solo_entrenadora
from pg_policies
where schemaname = 'public' and qual like '%is_coach()%' and with_check like '%is_coach()%'
  and policyname in ('coach leads', 'coach manages exercises', 'coach manages programs',
    'coach manages program_exercises', 'coach manages meal_plans', 'coach manages meals', 'coach manages faqs');
