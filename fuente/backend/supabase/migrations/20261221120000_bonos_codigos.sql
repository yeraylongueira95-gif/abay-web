-- =====================================================================
--  Bonos regalo: código correlativo y nuevos servicios
--
--  Alex (11 y 19 dic 2026):
--    · el bono vale lo que vale el servicio;
--    · la tarjeta que recibe la persona NO lleva precio;
--    · hay que codificarlos todos, con un número tipo 27/0001, 27/0002…,
--      para reconocerlo cuando lo presenten en el centro;
--    · se añaden las valoraciones para regalar (tres niveles) y la
--      sesión suelta de funcional.
--
--  El código se emite UNA sola vez, cuando el banco confirma el cobro,
--  dentro de confirmar_pedido. Si el aviso de Cecabank llega repetido,
--  el pedido ya está en 'pagado' y no se emite nada nuevo.
-- =====================================================================

-- ---------------------------------------------------------------------
--  1. Packs que no se cuentan por sesiones (los niveles de valoración)
-- ---------------------------------------------------------------------
alter table tienda_producto add column if not exists etiqueta text;

comment on column tienda_producto.etiqueta is
  'Lo que se lee en el botón del pack: "5 sesiones", "Nivel 2"… Si está vacío se compone con sesiones.';

update tienda_producto
   set etiqueta = case when sesiones = 1 then '1 sesión' else sesiones || ' sesiones' end
 where familia = 'bono' and etiqueta is null and sesiones is not null;

-- ---------------------------------------------------------------------
--  2. Los bonos emitidos, uno por tarjeta
-- ---------------------------------------------------------------------
create table if not exists tienda_bono_serie (
  serie  text primary key,
  ultimo integer not null default 0 check (ultimo >= 0)
);

create table if not exists tienda_bono (
  codigo      text primary key,
  pedido_id   uuid not null references tienda_pedido(id) on delete cascade,
  producto_id text not null,
  nombre      text not null,
  emitido_en  timestamptz not null default now(),
  canjeado_en timestamptz,
  notas       text
);

create index if not exists tienda_bono_pedido_idx on tienda_bono (pedido_id);
create index if not exists tienda_bono_emitido_idx on tienda_bono (emitido_en desc);

alter table tienda_bono_serie enable row level security;
alter table tienda_bono       enable row level security;

comment on table tienda_bono is
  'Un apunte por tarjeta regalo vendida. canjeado_en se rellena a mano cuando la presentan en el centro.';

-- ---------------------------------------------------------------------
--  3. Emitir un código
--
--  La serie son las dos cifras del año que decida el centro (ajuste
--  'bono_serie'). Cambiarla hace que la numeración vuelva a empezar en
--  0001 sin pisar los códigos ya dados, porque la serie forma parte del
--  código: 27/0001 y 28/0001 son dos tarjetas distintas.
-- ---------------------------------------------------------------------
create or replace function emitir_bono(p_pedido uuid, p_producto text, p_nombre text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_serie  text;
  v_n      integer;
  v_codigo text;
begin
  select nullif(trim(valor), '') into v_serie from tienda_ajuste where clave = 'bono_serie';
  v_serie := coalesce(v_serie, to_char(now(), 'YY'));

  --  Crear la serie y subir el contador en una sola sentencia: así dos
  --  pedidos a la vez no pueden llevarse el mismo número ni fallar porque
  --  la fila de la serie la acabe de crear el otro.
  insert into tienda_bono_serie (serie, ultimo) values (v_serie, 1)
    on conflict (serie) do update set ultimo = tienda_bono_serie.ultimo + 1
  returning ultimo into v_n;

  v_codigo := v_serie || '/' || lpad(v_n::text, 4, '0');

  insert into tienda_bono (codigo, pedido_id, producto_id, nombre)
    values (v_codigo, p_pedido, p_producto, p_nombre);

  return v_codigo;
end;
$$;

revoke all on function emitir_bono(uuid, text, text) from public, anon, authenticated;

-- ---------------------------------------------------------------------
--  4. Confirmar el pedido: lo de antes, y además emitir una tarjeta por
--     cada unidad de bono comprada.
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
  v_prod   tienda_producto%rowtype;
  v_i      integer;
begin
  select * into v_pedido from tienda_pedido where ref = p_ref for update;
  if not found then
    return 'desconocido';
  end if;

  -- si ya estaba cobrado, no volvemos a descontar ni a emitir bonos:
  -- el aviso de Cecabank puede repetirse
  if v_pedido.estado = 'pagado' then
    return 'ok';
  end if;

  if v_pedido.total_cent <> p_importe_cent then
    update tienda_pedido set estado = 'importe_mal', aviso_recibido_en = now()
      where id = v_pedido.id;
    return 'importe';
  end if;

  -- 1) comprobar que hay de todo (lo ilimitado no lleva stock)
  for v_linea in select * from tienda_linea where pedido_id = v_pedido.id loop
    select * into v_prod from tienda_producto where id = v_linea.producto_id;
    continue when coalesce(v_prod.ilimitado, false);

    select unidades into v_hay from tienda_stock
      where producto_id = v_linea.producto_id and talla = v_linea.talla
      for update;
    if not found or v_hay < v_linea.unidades then
      update tienda_pedido set estado = 'sin_stock', aviso_recibido_en = now()
        where id = v_pedido.id;
      return 'sin_stock';
    end if;
  end loop;

  -- 2) descontar lo que lleve stock y emitir una tarjeta por cada bono
  for v_linea in select * from tienda_linea where pedido_id = v_pedido.id loop
    select * into v_prod from tienda_producto where id = v_linea.producto_id;

    if coalesce(v_prod.familia, 'ropa') = 'bono' then
      for v_i in 1 .. v_linea.unidades loop
        perform emitir_bono(v_pedido.id, v_linea.producto_id, v_linea.nombre);
      end loop;
    end if;

    continue when coalesce(v_prod.ilimitado, false);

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

-- ---------------------------------------------------------------------
--  5. Valoraciones para regalar: tres niveles.
--
--  Los nombres de los niveles están PUESTOS A OJO: hay que cambiarlos por
--  como los llame el centro antes de ponerlos a la venta, igual que los
--  precios. Siguen la misma regla que el resto: 1 céntimo y apagados.
-- ---------------------------------------------------------------------
insert into tienda_producto
  (id, nombre, precio_cent, activo, ilimitado, familia, servicio, sesiones, etiqueta, orden) values
  ('bono-valoracion-1', 'Valoración · Nivel 1', 1, false, true, 'bono', 'valoracion', 1, 'Nivel 1', 51),
  ('bono-valoracion-2', 'Valoración · Nivel 2', 1, false, true, 'bono', 'valoracion', 1, 'Nivel 2', 52),
  ('bono-valoracion-3', 'Valoración · Nivel 3', 1, false, true, 'bono', 'valoracion', 1, 'Nivel 3', 53)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
--  6. La serie con la que empiezan los códigos
-- ---------------------------------------------------------------------
insert into tienda_ajuste (clave, valor) values
  ('bono_serie', '27')   -- 27/0001, 27/0002… Cambiar a '28' para empezar de nuevo.
on conflict (clave) do nothing;
