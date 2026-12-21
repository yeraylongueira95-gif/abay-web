-- =====================================================================
--  Tercera forma de pago: pagar al recoger en el centro
--
--  El pedido se guarda igual que uno pagado con tarjeta (se descuenta el
--  stock y se numeran las tarjetas regalo), pero queda en estado
--  'reservado' en vez de 'pagado': el dinero se cobra en el mostrador.
--
--  Cuando el cliente pasa por el centro y paga:
--    update tienda_pedido set estado = 'pagado', pagado_en = now()
--     where ref = 'ABAY-XXXXXX';
--
--  Si no aparece nadie:
--    update tienda_pedido set estado = 'anulado' where ref = 'ABAY-XXXXXX';
--  (y devolver a mano las unidades a tienda_stock, si era ropa).
-- =====================================================================

alter table tienda_pedido drop constraint if exists tienda_pedido_metodo_check;
alter table tienda_pedido add  constraint tienda_pedido_metodo_check
  check (metodo in ('tarjeta', 'bizum', 'centro'));

alter table tienda_pedido drop constraint if exists tienda_pedido_estado_check;
alter table tienda_pedido add  constraint tienda_pedido_estado_check
  check (estado in ('pendiente', 'reservado', 'pagado', 'sin_stock', 'importe_mal', 'anulado'));

-- ---------------------------------------------------------------------
--  El trabajo de siempre, con el estado final como parámetro. Es el
--  único sitio donde se descuenta stock y se emiten tarjetas regalo, y
--  sigue sin repetirse: si el pedido ya estaba apuntado, no hace nada.
-- ---------------------------------------------------------------------
create or replace function apuntar_pedido(p_ref text, p_importe_cent integer, p_estado text)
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
  if p_estado not in ('pagado', 'reservado') then
    raise exception 'estado no admitido: %', p_estado;
  end if;

  select * into v_pedido from tienda_pedido where ref = p_ref for update;
  if not found then
    return 'desconocido';
  end if;

  -- ya apuntado: ni se descuenta otra vez ni se emiten más bonos
  -- (el aviso de Cecabank puede repetirse)
  if v_pedido.estado in ('pagado', 'reservado') then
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
     set estado = p_estado,
         pagado_en         = case when p_estado = 'pagado' then now() else null end,
         aviso_recibido_en = case when p_estado = 'pagado' then now() else aviso_recibido_en end
   where id = v_pedido.id;

  return 'ok';
end;
$$;

revoke all on function apuntar_pedido(text, integer, text) from public, anon, authenticated;

--  Lo que llama aviso-pago cuando el banco confirma el cobro.
create or replace function confirmar_pedido(p_ref text, p_importe_cent integer)
returns text
language sql
security definer
set search_path = public
as $$ select apuntar_pedido(p_ref, p_importe_cent, 'pagado'); $$;

--  Lo que llama crear-pedido cuando se paga al recoger.
create or replace function reservar_pedido(p_ref text, p_importe_cent integer)
returns text
language sql
security definer
set search_path = public
as $$ select apuntar_pedido(p_ref, p_importe_cent, 'reservado'); $$;

revoke all on function confirmar_pedido(text, integer) from public, anon, authenticated;
revoke all on function reservar_pedido(text, integer)  from public, anon, authenticated;
