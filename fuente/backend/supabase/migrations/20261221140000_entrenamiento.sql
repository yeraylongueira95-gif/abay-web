-- =====================================================================
--  Solo entrenamiento: la parte de salud, apagada
--
--  El centro no puede anunciar ni vender los servicios sanitarios
--  (fisioterapia, recuperación, nutrición, antropometría y seguimiento
--  online) hasta que esté resuelto el registro sanitario.
--
--  No se borran: se quedan en la base con sus precios buenos y apagados.
--  El día que llegue el registro, basta con:
--
--    update tienda_producto set activo = true
--     where servicio in ('fisio-consulta','fisio-descarga','fisio-preso',
--                        'nutricion','antropometria','online');
--
--  Lo que sí se puede regalar ahora son bonos de entrenamiento.
-- =====================================================================

update tienda_producto
   set activo = false
 where familia = 'bono'
   and servicio in ('fisio-consulta', 'fisio-descarga', 'fisio-preso',
                    'nutricion', 'antropometria', 'online');

-- ---------------------------------------------------------------------
--  Entrenamiento: sesiones sueltas
--
--  Precios dados por el centro: 36 € la sesión de entrenamiento personal
--  y 17 € la de funcional.
--
--  Faltan aquí, porque todavía no hay precio:
--    · las mensualidades (personal y funcional)
--    · las valoraciones 1.0, 2.0 y 3.0
--  Se añaden con un insert igual que este, con su servicio y su orden.
-- ---------------------------------------------------------------------
insert into tienda_producto
  (id, nombre, precio_cent, activo, ilimitado, familia, servicio, sesiones, etiqueta, detalle, orden) values
  ('personal-1', 'Entrenamiento personal · 1 sesión', 3600, true, true, 'bono', 'personal',  1, '1 sesión',
   'Una sesión con entrenador, con cita previa', 11),
  ('funcional-1', 'Funcional · 1 sesión',             1700, true, true, 'bono', 'funcional', 1, '1 sesión',
   'Una clase de funcional, según disponibilidad', 21)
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
