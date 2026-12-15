-- =====================================================================
--  Bonos de sesiones y tarjeta regalo
--
--  Hasta ahora la tienda solo vendía ropa: cada producto tenía tallas y
--  un número de unidades. Un bono no es eso: no tiene talla, no se agota
--  y se entrega en su estuche para recoger en el centro.
--
--  Para que quepa en las mismas tablas se añaden cuatro columnas y los
--  bonos se marcan como ilimitados, que es lo único que cambia de verdad
--  en la mecánica del pedido.
-- =====================================================================

alter table tienda_producto
  add column if not exists ilimitado boolean not null default false,
  add column if not exists familia   text    not null default 'ropa',
  add column if not exists servicio  text,
  add column if not exists sesiones  integer,
  add column if not exists orden     integer not null default 0;

alter table tienda_producto drop constraint if exists tienda_producto_familia_chk;
alter table tienda_producto add  constraint tienda_producto_familia_chk
  check (familia in ('ropa','bono'));

comment on column tienda_producto.ilimitado is
  'true = no lleva control de stock (bonos y tarjetas regalo).';
comment on column tienda_producto.familia is
  'ropa = camisetas y tote; bono = sesiones para regalar.';
comment on column tienda_producto.servicio is
  'Pilar de ABAY al que pertenece el bono: personal, funcional, rendimiento, salud.';
comment on column tienda_producto.sesiones is
  'Cuántas sesiones incluye el bono.';

-- ---------------------------------------------------------------------
--  Confirmar un pedido: igual que antes, pero los productos ilimitados
--  no se comprueban ni se descuentan (no tienen fila en tienda_stock).
-- ---------------------------------------------------------------------
create or replace function confirmar_pedido(p_ref text, p_importe_cent integer)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pedido tienda_pedido%rowtype;
  v_linea  tienda_linea%rowtype;
  v_hay    integer;
  v_ilim   boolean;
begin
  select * into v_pedido from tienda_pedido where ref = p_ref for update;
  if not found then
    return 'desconocido';
  end if;

  -- si ya estaba cobrado, no volvemos a descontar: el aviso puede repetirse
  if v_pedido.estado = 'pagado' then
    return 'ok';
  end if;

  if v_pedido.total_cent <> p_importe_cent then
    update tienda_pedido set estado = 'importe_mal', aviso_recibido_en = now()
      where id = v_pedido.id;
    return 'importe';
  end if;

  -- 1) comprobar que hay de todo (saltando lo que no lleva stock)
  for v_linea in select * from tienda_linea where pedido_id = v_pedido.id loop
    select coalesce(ilimitado, false) into v_ilim
      from tienda_producto where id = v_linea.producto_id;
    continue when coalesce(v_ilim, false);

    select unidades into v_hay from tienda_stock
      where producto_id = v_linea.producto_id and talla = v_linea.talla
      for update;
    if not found or v_hay < v_linea.unidades then
      update tienda_pedido set estado = 'sin_stock', aviso_recibido_en = now()
        where id = v_pedido.id;
      return 'sin_stock';
    end if;
  end loop;

  -- 2) descontar
  for v_linea in select * from tienda_linea where pedido_id = v_pedido.id loop
    select coalesce(ilimitado, false) into v_ilim
      from tienda_producto where id = v_linea.producto_id;
    continue when coalesce(v_ilim, false);

    update tienda_stock set unidades = unidades - v_linea.unidades
      where producto_id = v_linea.producto_id and talla = v_linea.talla;
  end loop;

  update tienda_pedido
     set estado = 'pagado', pagado_en = now(), aviso_recibido_en = now()
   where id = v_pedido.id;

  return 'ok';
end;
$$;

revoke all on function confirmar_pedido(text, integer) from public, anon, authenticated;

-- =====================================================================
--  Los bonos, uno por servicio y por número de sesiones.
--
--  ### FALTAN LOS PRECIOS ###
--  Salen con precio de 1 céntimo y activo = false a propósito: así no
--  aparecen en la web ni se pueden comprar. Para ponerlos a la venta,
--  en el SQL Editor de Supabase, con el precio REAL en céntimos:
--
--      update tienda_producto set precio_cent = 4500, activo = true
--       where id = 'bono-personal-1';
--
--  (4500 = 45,00 €). Repetir con cada uno. El que no tenga precio real
--  se queda en activo = false y la web sigue mandando a WhatsApp.
--  La web no deja comprar nada por debajo de 1 €, por si acaso.
-- =====================================================================
insert into tienda_producto (id, nombre, precio_cent, activo, ilimitado, familia, servicio, sesiones, orden) values
  ('bono-personal-1',     'Entrenamiento personal · 1 sesión',    1, false, true, 'bono', 'personal',     1,  11),
  ('bono-personal-5',     'Entrenamiento personal · 5 sesiones',  1, false, true, 'bono', 'personal',     5,  12),
  ('bono-personal-10',    'Entrenamiento personal · 10 sesiones', 1, false, true, 'bono', 'personal',    10,  13),

  ('bono-funcional-1',    'Funcional · 1 sesión',                 1, false, true, 'bono', 'funcional',    1,  21),
  ('bono-funcional-5',    'Funcional · 5 sesiones',               1, false, true, 'bono', 'funcional',    5,  22),
  ('bono-funcional-10',   'Funcional · 10 sesiones',              1, false, true, 'bono', 'funcional',   10,  23),

  ('bono-rendimiento-1',  'Rendimiento · 1 sesión',               1, false, true, 'bono', 'rendimiento',  1,  31),
  ('bono-rendimiento-5',  'Rendimiento · 5 sesiones',             1, false, true, 'bono', 'rendimiento',  5,  32),
  ('bono-rendimiento-10', 'Rendimiento · 10 sesiones',            1, false, true, 'bono', 'rendimiento', 10,  33),

  ('bono-salud-1',        'Fisioterapia · 1 sesión',              1, false, true, 'bono', 'salud',        1,  41),
  ('bono-salud-5',        'Fisioterapia · 5 sesiones',            1, false, true, 'bono', 'salud',        5,  42),
  ('bono-salud-10',       'Fisioterapia · 10 sesiones',           1, false, true, 'bono', 'salud',       10,  43)
on conflict (id) do nothing;

--  Cuánto dura un bono antes de caducar. Vacío a propósito: hasta que el
--  centro lo diga, la web no promete ningún plazo. Para ponerlo:
--      update tienda_ajuste set valor = 'Validez de 12 meses desde la compra'
--       where clave = 'bono_validez';
--  Lo mismo hay que escribir en el punto 9 de /condiciones/.
insert into tienda_ajuste (clave, valor) values
  ('bono_validez', null)
on conflict (clave) do nothing;
