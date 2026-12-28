-- ============================================================
-- 0030 — Recetas nuevas: raciones y borrado de las antiguas.
--
--  · BORRA todas las recetas y TODAS las categorías que haya: Nathalie
--    empieza de cero con recetas hechas con la base de alimentos. No se
--    pueden recuperar.
--    NO toca los planes: meals guarda su propia copia de cada receta.
--  · recipes.servings: raciones que salen (1 por defecto). Los ingredientes
--    son de la receta entera; kcal y macros, de UNA ración.
--
-- Los ingredientes con alimento van en la columna de siempre (jsonb) de
-- meals y recipes: {name, qty, unit:"g", food_id, kcal100, protein100,
-- fat100, carbs100}. Las comidas antiguas siguen siendo líneas de texto.
--
-- Se puede repetir: el borrado solo se hace la primera vez (mientras no
-- existe la columna servings), así que repetirla NO borra recetas nuevas.
-- Ejecutar entera en el SQL Editor DESPUÉS de 0029.
-- ============================================================

-- ---------- 1. Recuento antes ----------
drop table if exists pg_temp.antes_0030;
create temp table antes_0030 as
select
  (select count(*) from public.recipes) as recetas,
  (select count(*) from public.recipe_categories) as categorias,
  (select count(*) from public.meals) as comidas;

-- ---------- 2. Borrado (solo la primera vez) ----------
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'recipes' and column_name = 'servings') then
    delete from public.recipes where true;
    delete from public.recipe_categories where true;
  end if;
end $$;

-- ---------- 3. Raciones ----------
alter table public.recipes add column if not exists servings int not null default 1;
alter table public.recipes drop constraint if exists recipes_servings_check;
alter table public.recipes add constraint recipes_servings_check check (servings between 1 and 50);

-- ---------- Comprobación ----------
select
  a.recetas    as recetas_antes,
  (select count(*) from public.recipes) as recetas_despues,
  a.categorias as categorias_antes,
  (select count(*) from public.recipe_categories) as categorias_despues,
  a.comidas = (select count(*) from public.meals) as comidas_intactas,
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'recipes' and column_name = 'servings') as columna_raciones
from antes_0030 a;
-- Esperado la primera vez: (las que hubiera) | 0 | (las que hubiera) | 0 | true | 1
