-- =====================================================================
--  Los bonos, con los precios reales de las tarifas del centro
--
--  Salen de las tres fichas de ABAY (nutrición, fisioterapia y
--  recuperación, rendimiento). Sustituyen a los bonos de relleno que
--  dejaron las migraciones anteriores, que nunca estuvieron a la venta.
--
--  Lo que NO entra aquí, porque no hay tarifa publicada:
--    · entrenamiento personal
--    · funcional
--    · rendimiento (la ficha no lleva precios: es un plan a medida)
--  Cuando el centro los pase, se añaden igual que estos.
-- =====================================================================

alter table tienda_producto add column if not exists detalle text;

comment on column tienda_producto.detalle is
  'Letra pequeña del pack: duración de la sesión, validez del bono…';

-- Fuera los bonos de relleno: 1 céntimo y apagados, nunca se vendió ninguno.
delete from tienda_producto where familia = 'bono' and activo = false and precio_cent < 100;

-- ---------------------------------------------------------------------
--  Fisioterapia y recuperación
--
--  En la ficha, bajo cada tratamiento hay tres datos ("45-60' · 6 meses ·
--  3 meses") que siguen el orden de las columnas: duración de la sesión,
--  validez del bono de 10 y validez del bono de 5.
-- ---------------------------------------------------------------------
insert into tienda_producto
  (id, nombre, precio_cent, activo, ilimitado, familia, servicio, sesiones, etiqueta, detalle, orden) values
  ('fisio-consulta-1',  'Fisioterapia · 1 sesión',   4400, true, true, 'bono', 'fisio-consulta',  1, '1 sesión',   'Sesión de 45-60 min',                  111),
  ('fisio-consulta-5',  'Fisioterapia · Bono de 5',  21000, true, true, 'bono', 'fisio-consulta',  5, 'Bono de 5',  'Sesiones de 45-60 min · 3 meses para usarlo', 112),
  ('fisio-consulta-10', 'Fisioterapia · Bono de 10', 40000, true, true, 'bono', 'fisio-consulta', 10, 'Bono de 10', 'Sesiones de 45-60 min · 6 meses para usarlo', 113),

  ('fisio-descarga-1',  'Descarga · 1 sesión',    2900, true, true, 'bono', 'fisio-descarga',  1, '1 sesión',   'Sesión de 25 min',                  121),
  ('fisio-descarga-5',  'Descarga · Bono de 5',  13500, true, true, 'bono', 'fisio-descarga',  5, 'Bono de 5',  'Sesiones de 25 min · 2 meses para usarlo', 122),
  ('fisio-descarga-10', 'Descarga · Bono de 10', 25000, true, true, 'bono', 'fisio-descarga', 10, 'Bono de 10', 'Sesiones de 25 min · 4 meses para usarlo', 123),

  ('fisio-preso-1',  'Presoterapia · 1 sesión',   1700, true, true, 'bono', 'fisio-preso',  1, '1 sesión',   'Sesión de 20 min',                  131),
  ('fisio-preso-5',  'Presoterapia · Bono de 5',  8000, true, true, 'bono', 'fisio-preso',  5, 'Bono de 5',  'Sesiones de 20 min · 2 meses para usarlo', 132),
  ('fisio-preso-10', 'Presoterapia · Bono de 10',15000, true, true, 'bono', 'fisio-preso', 10, 'Bono de 10', 'Sesiones de 20 min · 4 meses para usarlo', 133)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
--  Nutrición
-- ---------------------------------------------------------------------
insert into tienda_producto
  (id, nombre, precio_cent, activo, ilimitado, familia, servicio, sesiones, etiqueta, detalle, orden) values
  ('nutri-primera', 'Nutrición · Primera consulta',  5000, true, true, 'bono', 'nutricion',  1, 'Primera consulta',  'Consulta inicial y plan',        211),
  ('nutri-control', 'Nutrición · Sesión de control', 4000, true, true, 'bono', 'nutricion',  1, 'Sesión de control', 'Seguimiento, para quien ya empezó', 212),
  ('nutri-bono10',  'Nutrición · Bono de 10',       30000, true, true, 'bono', 'nutricion', 10, 'Bono de 10',        'Diez sesiones de consulta y seguimiento', 213),

  ('antro-sesion',     'Antropometría · Sesión',                4000, true, true, 'bono', 'antropometria', 1, 'Sesión',            'Medición de composición corporal', 221),
  ('antro-valoracion', 'Antropometría · Valoración inicial',    5000, true, true, 'bono', 'antropometria', 1, 'Valoración inicial','Primera medición completa',        222),
  ('antro-informe',    'Antropometría · Informe antropométrico',6000, true, true, 'bono', 'antropometria', 1, 'Informe',           'Medición con informe escrito',     223),

  ('online-basic', 'Nutrición online · Basic',  4000, true, true, 'bono', 'online', 1, 'Basic', 'Seguimiento en la app Ennutro', 231),
  ('online-sport', 'Nutrición online · Sport',  9000, true, true, 'bono', 'online', 1, 'Sport', 'Seguimiento en la app Ennutro', 232),
  ('online-pro',   'Nutrición online · Pro',   11000, true, true, 'bono', 'online', 1, 'Pro',   'Seguimiento en la app Ennutro', 233)
on conflict (id) do nothing;
