-- ============================================================
-- 0019 — Medidas por lado: bíceps, muslo y gemelo izquierdo y derecho.
-- Lista y orden de Nathalie: Cuello, Pecho, Bíceps izq/der, Cintura,
-- Cadera, Muslo izq/der, Gemelo izq/der (más el peso).
--
-- Todas nullable y numeric(5,1), como el resto de medidas (0009).
-- No borra ninguna columna: arm_cm, thigh_cm, calf_cm y shoulders_cm
-- pasan a ser de legado (como legs_cm). Salen del formulario, pero los
-- valores antiguos se siguen viendo en la app si los hay. No se
-- convierten a izquierdo/derecho.
-- No toca RLS: las policies de measurements son por fila y cubren las
-- columnas nuevas.
-- Re-ejecutable. Ejecutar en el SQL Editor DESPUÉS de 0018.
-- ============================================================

alter table public.measurements
  add column if not exists biceps_l_cm numeric(5,1),   -- bíceps izquierdo
  add column if not exists biceps_r_cm numeric(5,1),   -- bíceps derecho
  add column if not exists thigh_l_cm  numeric(5,1),   -- muslo izquierdo
  add column if not exists thigh_r_cm  numeric(5,1),   -- muslo derecho
  add column if not exists calf_l_cm   numeric(5,1),   -- gemelo izquierdo
  add column if not exists calf_r_cm   numeric(5,1);   -- gemelo derecho

comment on column public.measurements.arm_cm       is 'Legado (0019): brazo sin lado. Sustituida por biceps_l_cm / biceps_r_cm.';
comment on column public.measurements.thigh_cm     is 'Legado (0019): muslo sin lado. Sustituida por thigh_l_cm / thigh_r_cm.';
comment on column public.measurements.calf_cm      is 'Legado (0019): gemelo sin lado. Sustituida por calf_l_cm / calf_r_cm.';
comment on column public.measurements.shoulders_cm is 'Legado (0019): fuera del formulario; se muestra si hay datos.';
comment on column public.measurements.legs_cm      is 'Legado (0009): nunca tuvo formulario.';

-- ---------- Comprobación (deben salir las 6 columnas, numeric(5,1)) ----------
select column_name, data_type, numeric_precision, numeric_scale
from information_schema.columns
where table_schema = 'public' and table_name = 'measurements'
  and column_name in ('biceps_l_cm','biceps_r_cm','thigh_l_cm','thigh_r_cm','calf_l_cm','calf_r_cm')
order by column_name;
