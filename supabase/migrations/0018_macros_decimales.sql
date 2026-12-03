-- 0018 · Macros con decimales en los planes de comida
-- meals.kcal/protein_g/fat_g/carbs_g y meal_plans.kcal_target/protein_g/
-- fat_g/carbs_g eran int (0001): un 6,95 daba error al añadir la comida.
-- Pasan a numeric(6,1) (hasta 99.999,9). Los valores que ya hay se conservan.
-- Re-ejecutable: cambiar numeric(6,1) a numeric(6,1) no hace nada.

-- Comprobación previa: si alguna vista depende de estas columnas, el
-- cambio de tipo fallaría a medias; mejor parar con un mensaje claro.
do $$
declare deps text;
begin
  select string_agg(distinct format('%s.%s (usa %s.%s)', v.view_schema, v.view_name, v.table_name, v.column_name), ', ')
    into deps
  from information_schema.view_column_usage v
  where v.table_schema = 'public'
    and (v.table_name, v.column_name) in (
      ('meals', 'kcal'), ('meals', 'protein_g'), ('meals', 'fat_g'), ('meals', 'carbs_g'),
      ('meal_plans', 'kcal_target'), ('meal_plans', 'protein_g'), ('meal_plans', 'fat_g'), ('meal_plans', 'carbs_g'));
  if deps is not null then
    raise exception 'Hay vistas que dependen de las macros: %', deps;
  end if;
end $$;

alter table meals
  alter column kcal      type numeric(6,1),
  alter column protein_g type numeric(6,1),
  alter column fat_g     type numeric(6,1),
  alter column carbs_g   type numeric(6,1);

alter table meal_plans
  alter column kcal_target type numeric(6,1),
  alter column protein_g   type numeric(6,1),
  alter column fat_g       type numeric(6,1),
  alter column carbs_g     type numeric(6,1);
