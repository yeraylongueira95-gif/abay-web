# Modelo de amenazas

Este documento es público. Aquí van principios, no claves ni fallos abiertos.

## Qué se protege

1. El dinero: que nadie pague menos ni reciba algo sin pagarlo.
2. Los datos de los compradores: nombre, email, teléfono, dirección e IP.
3. Las claves del TPV, de Supabase y del correo.
4. El stock y los códigos de las tarjetas regalo.

## De quién no nos fiamos

- **Del navegador.** Precio, stock y disponibilidad se recalculan en
  `crear-pedido`. Nunca se acepta un importe del cliente.
- **De la vuelta a la web tras pagar.** Un cobro solo es bueno cuando
  `aviso-pago` valida la firma del banco y el importe.
- **De los avisos repetidos o fuera de orden.** Procesar dos veces el mismo
  aviso no puede descontar stock ni emitir códigos dos veces.

## Reglas que no se rompen

- Las claves viven en los secretos de Supabase. Nunca en el repositorio, los
  registros, el chat ni la respuesta al navegador.
- Las tablas de la tienda tienen RLS sin políticas: solo entra el servidor.
  No se añade acceso público para resolver un problema de la web.
- Las dos funciones van con `verify_jwt = false` a propósito, porque el banco y
  el carrito no mandan token. Su protección es validar todo lo que reciben.
- Los registros llevan la referencia del pedido, no los datos de la persona.
- Los cambios de firma se comprueban con los ejemplos oficiales del banco.

## Qué no nos preocupa

- Que se vean el catálogo, los precios, las unidades o la dirección de la API:
  son públicos.
- Que se lea el código de la web. La seguridad no depende de esconderlo.

No hace falta endurecer estas partes a costa de complicar la compra.
