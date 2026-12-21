-- =====================================================================
--  Mensualidades de entrenamiento y valoraciones, para regalar
--
--  Precios del folleto de tarifas de ABAY:
--
--   PERSONAL (€/mes por persona, final)   1 día   2 días   3 días
--     Individual                            155      288      432
--     Pareja (por persona)                  116      216      324
--     Trío   (por persona)                   99      184      276
--
--   FUNCIONAL (€/mes por persona, final)  1 día   2 días   3 días
--     Grupo de 3-4 personas                  73      136      204
--     Grupo de 5-6 personas                  60      112      168
--     Grupo de 7-8 personas                  47       88      132
--
--   RENDIMIENTO · VALORACIÓN (pago único)
--     1.0  artromuscular-analítica                              45
--     2.0  + estructural-antropométrica                         80
--     3.0  + biomecánica-funcional                             150
--
--  De todo eso, a la web van solo los precios que una persona de fuera
--  puede comprar sin saber nada más:
--    · personal, individual (pareja y trío son precios POR PERSONA: no
--      se pueden regalar sueltos, hacen falta dos o tres)
--    · funcional, el precio del grupo de 3-4, que es el más alto: así el
--      regalo vale para cualquier grupo en el que acabe entrando
--  El folleto tiene además la fila de 4 sesiones/semana y los tres
--  niveles de ASESORAMIENTO (120, 150 y 180 €/mes), que no se ponen a la
--  venta porque no están en los carteles públicos.
-- =====================================================================

insert into tienda_producto
  (id, nombre, precio_cent, activo, ilimitado, familia, servicio, sesiones, etiqueta, detalle, orden) values

  ('personal-mes-1', 'Entrenamiento personal · 1 mes, 1 día por semana',  15500, true, true, 'bono', 'personal',  4, '1 día/semana',
   'Un mes de entrenamiento individual. Horarios a convenir con el entrenador', 12),
  ('personal-mes-2', 'Entrenamiento personal · 1 mes, 2 días por semana', 28800, true, true, 'bono', 'personal',  8, '2 días/semana',
   'Un mes de entrenamiento individual. Horarios a convenir con el entrenador', 13),
  ('personal-mes-3', 'Entrenamiento personal · 1 mes, 3 días por semana', 43200, true, true, 'bono', 'personal', 12, '3 días/semana',
   'Un mes de entrenamiento individual. Horarios a convenir con el entrenador', 14),

  ('funcional-mes-1', 'Funcional · 1 mes, 1 día por semana',  7300, true, true, 'bono', 'funcional',  4, '1 día/semana',
   'Un mes en grupo reducido, con horario fijo. Se pueden recuperar sesiones dentro del mes', 22),
  ('funcional-mes-2', 'Funcional · 1 mes, 2 días por semana', 13600, true, true, 'bono', 'funcional',  8, '2 días/semana',
   'Un mes en grupo reducido, con horario fijo. Se pueden recuperar sesiones dentro del mes', 23),
  ('funcional-mes-3', 'Funcional · 1 mes, 3 días por semana', 20400, true, true, 'bono', 'funcional', 12, '3 días/semana',
   'Un mes en grupo reducido, con horario fijo. Se pueden recuperar sesiones dentro del mes', 24),

  ('valoracion-10', 'Valoración · Nivel 1.0',  4500, true, true, 'bono', 'valoracion', 1, 'Nivel 1.0',
   'Valoración artromuscular y analítica', 31),
  ('valoracion-20', 'Valoración · Nivel 2.0',  8000, true, true, 'bono', 'valoracion', 1, 'Nivel 2.0',
   'Artromuscular y analítica, más estructural y antropométrica', 32),
  ('valoracion-30', 'Valoración · Nivel 3.0', 15000, true, true, 'bono', 'valoracion', 1, 'Nivel 3.0',
   'Lo anterior, más biomecánica y funcional', 33)

on conflict (id) do update
  set nombre      = excluded.nombre,
      precio_cent = excluded.precio_cent,
      activo      = excluded.activo,
      ilimitado   = excluded.ilimitado,
      familia     = excluded.familia,
      servicio    = excluded.servicio,
      sesiones    = excluded.sesiones,
      etiqueta    = excluded.etiqueta,
      detalle     = excluded.detalle,
      orden       = excluded.orden;

--  La sesión suelta de funcional pasa a decir de qué grupo es su precio.
update tienda_producto
   set detalle = 'Una clase en grupo reducido, según disponibilidad'
 where id = 'funcional-1';
