# Tienda de ABAY — carrito y cobro con el TPV de Cecabank

La web es estática (GitHub Pages). El cobro **no puede** salir de ahí: la clave de
cifrado del TPV firma los importes, y si viajara en el JavaScript cualquiera
podría pagar 1 € por una camiseta. Por eso hay dos funciones de servidor en
Supabase que son las que calculan el precio y firman.

```
Navegador                Supabase                     Cecabank
---------                --------                     --------
carrito  ── POST ──▶ crear-pedido
                     (precio y stock de la BBDD,
                      firma SHA-256)
         ◀── formulario firmado ──┘
   │
   └── POST ───────────────────────────────────────▶ pantalla de pago
                                                      (tarjeta o Bizum)
                     aviso-pago ◀── aviso on-line ───┘
                     (comprueba firma, descuenta
                      stock, marca PAGADO)
                     ── $*$OKY$*$ ──────────────────▶
   ◀── vuelve a /pedido/gracias/ ──────────────────────┘
```

El pedido solo se da por bueno con el **aviso on-line**, nunca con la vuelta del
cliente a la web: la URL_OK solo se llama si el cliente pulsa ACEPTAR.

## Qué hay aquí

| Archivo | Para qué |
|---|---|
| `supabase/migrations/20261105120000_tienda.sql` | tablas, stock, función `confirmar_pedido` y datos de salida |
| `supabase/functions/_compartido/ceca.ts` | firmas SHA-256 del TPV (manual 8.21) |
| `supabase/functions/crear-pedido/index.ts` | valida el carrito, guarda el pedido y firma el formulario |
| `supabase/functions/aviso-pago/index.ts` | recibe el aviso de Cecabank y marca el pedido pagado |
| `prueba-firma.mjs` | comprueba el algoritmo contra el ejemplo del manual |

## Estado del montaje (5 nov 2026)

Ya hecho, no hay que repetirlo:

- Proyecto de Supabase **ABAY tienda**, referencia `gqwacqkyvecuojkfgxiq`, región París (eu-west-3).
  Panel: https://supabase.com/dashboard/project/gqwacqkyvecuojkfgxiq
- Tablas y función `confirmar_pedido` aplicadas (`db push`).
- Las dos funciones publicadas y el catálogo respondiendo en
  `https://gqwacqkyvecuojkfgxiq.supabase.co/functions/v1/crear-pedido`
- Contraseña de la base de datos: en `clave-base-de-datos-supabase.txt`, en la
  raíz de *Web ABAY* (fuera del repositorio). **Pásala al gestor de contraseñas
  y borra el archivo.**

Lo que falta, en un comando:

```bash
cd ~/Desktop/"Web ABAY" && bash src/backend/claves-tpv.sh
```

Pide las cuatro claves del TPV, las guarda como secretos en Supabase, prueba
que la firma sale bien, enciende el carrito en la web y la publica. Mientras no
se lance, la web sigue pidiendo por WhatsApp: no hay nada roto de cara al
público.

---

## Puesta en marcha: un solo comando

```
cd "~/Desktop/Web ABAY"
bash src/backend/montar.sh
```

El script entra en Supabase, crea o enlaza el proyecto, crea las tablas, pide
las claves del TPV (no se ven al escribirlas y no se guardan en el ordenador),
publica las dos funciones, enciende el carrito en la web, la reconstruye y la
sube. Al final imprime la URL que hay que pegar en la consola de Cecabank.

Lo de abajo es lo mismo paso a paso, por si algo falla o se quiere hacer a mano.

## Puesta en marcha paso a paso

### 1. Base de datos

En el proyecto de Supabase → SQL Editor → pegar el contenido de
`supabase/migrations/20261105120000_tienda.sql` y ejecutar. Después, lo mismo
con `supabase/migrations/20261215120000_bonos.sql` (bonos para regalar) y
`supabase/migrations/20261221120000_bonos_codigos.sql` (código de cada
tarjeta), `supabase/migrations/20261221130000_tarifas.sql` (los bonos con
los precios de las fichas del centro) y
`supabase/migrations/20261221140000_entrenamiento.sql` (apaga los servicios
sanitarios y pone a la venta los de entrenamiento) y
`supabase/migrations/20261221150000_mensualidades.sql` (mensualidades y
valoraciones) y `supabase/migrations/20261221160000_pago_al_recoger.sql`
(la tercera forma de pago).

Las tablas quedan con RLS y **sin ninguna política**: solo las funciones del
servidor (service_role) pueden leerlas. Desde el navegador no se ve nada.

### 2. Secretos

En Supabase → Project Settings → Edge Functions → Secrets. **Estos valores se
meten ahí directamente, no se mandan por chat ni se escriben en ningún archivo.**

| Secreto | De dónde sale |
|---|---|
| `CECA_CLAVE` | consola del TPV: clave de cifrado (una para pruebas y otra para producción) |
| `CECA_MERCHANT_ID` | alta del TPV (9 caracteres) |
| `CECA_ACQUIRER_BIN` | alta del TPV (10 caracteres) |
| `CECA_TERMINAL_ID` | alta del TPV (8 caracteres) |
| `CECA_ENTORNO` | `pruebas` al principio, `produccion` cuando esté probado |
| `WEB_URL` | `https://abayperformance.com` |
| `RESEND_API_KEY` | opcional: para que llegue un email con cada pedido |
| `EMAIL_AVISOS` | opcional: a quién avisar (se pueden poner varios separados por coma) |
| `EMAIL_REMITE` | opcional: remitente verificado en Resend |

`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` ya existen solas en las funciones.

### 3. Publicar las funciones

```
cd "src/backend/supabase"
supabase login
supabase link --project-ref TU_PROJECT_REF
supabase functions deploy crear-pedido
supabase functions deploy aviso-pago
```

Quedan en:
- `https://TU_PROJECT_REF.supabase.co/functions/v1/crear-pedido`
- `https://TU_PROJECT_REF.supabase.co/functions/v1/aviso-pago`

### 4. Configurar el TPV

En la consola de Cecabank (https://comercios.ceca.es/pruebas primero):

- **Comunicación on-line**: activarla y poner la URL de `aviso-pago`.
- **Respuesta requerida**: SÍ. Así, si nos quedamos sin stock, contestamos
  `$*$NOK$*$` y el cobro se anula solo en vez de tener que devolverlo a mano.
- **Comunicación on-line por email**: activarla también. Es la red de seguridad
  por si la función tarda más de 30 segundos.
- **Bizum**: si no aparece en la pantalla de pago, pedirlo a tpv@cecabank.es.

### 5. Decirle a la web dónde está el servidor

En `src/index.template.html`, dentro de `var TIENDA = {...}`, poner
`api: "https://TU_PROJECT_REF.supabase.co/functions/v1"`. Con eso aparece el
botón de carrito; mientras esté vacío, la web sigue pidiendo por WhatsApp.

Después: `python3 src/build.py` y publicar.

### 6. Probar

Entorno de pruebas, tarjetas del manual (caducidad: diciembre del año en curso,
CVV2 989):

```
5540500001000004    5020470001370055
5020080001000006    4507670001000009
```

Comprobar que el pedido queda en `pagado`, que el stock baja y que llega el
email. Luego cambiar `CECA_ENTORNO` a `produccion`, apuntar la consola de
producción al mismo `aviso-pago` y hacer una compra real de 1 € con una tarjeta
propia, anulándola después desde la consola.

## Cosas que hay que ajustar

- `tienda_ajuste.envio_cent` está **vacío**: mientras lo esté, la web solo
  ofrece recoger en el centro. Para abrir el envío:
  `update tienda_ajuste set valor = '495' where clave = 'envio_cent';`
  (495 = 4,95 €) y poner también `envio_texto`.
- `tienda_stock` para la tote bag está a 50 por poner algo: ajustar.
- **Los bonos a la venta son solo de entrenamiento**, once en total:

  | Servicio | Packs |
  |---|---|
  | Entrenamiento personal | 1 sesión 36 € · 1 día/sem 155 € · 2 días 288 € · 3 días 432 € |
  | Funcional | 1 sesión 17 € · 1 día/sem 73 € · 2 días 136 € · 3 días 204 € |
  | Valoración | 1.0 45 € · 2.0 80 € · 3.0 150 € |

  Salen del folleto de tarifas. Los de personal son los de **individual**
  (pareja y trío son precios por persona: no se pueden regalar sueltos) y
  los de funcional, los del **grupo de 3-4**, que es el precio más alto, de
  forma que el regalo vale para cualquier grupo. Fuera quedan la fila de 4
  sesiones/semana y los tres niveles de asesoramiento (120, 150 y 180 €/mes),
  que no están en los carteles públicos.

  **Los servicios sanitarios están apagados a propósito** (fisioterapia,
  descarga, presoterapia, nutrición, antropometría y seguimiento online).
  Siguen en la base con los precios buenos de las fichas, pero con
  `activo = false`: no se pueden anunciar ni vender hasta que esté resuelto
  el registro sanitario. El día que llegue:

  ```sql
  update tienda_producto set activo = true
   where servicio in ('fisio-consulta','fisio-descarga','fisio-preso',
                      'nutricion','antropometria','online');
  ```

  **Para añadir un pack nuevo**, una fila:

  ```sql
  insert into tienda_producto
    (id, nombre, precio_cent, activo, ilimitado, familia, servicio, sesiones, etiqueta, detalle, orden)
  values ('personal-mes-4', 'Entrenamiento personal · 1 mes, 4 días por semana',
          57600, true, true, 'bono', 'personal', 16, '4 días/semana',
          'Un mes de entrenamiento individual', 15);
  ```

  Las filas con el mismo `servicio` salen juntas bajo el mismo botón, en el
  orden que diga `orden`. La web no hay que tocarla.
- **El 10% de descuento para miembros de ABAY no se aplica en la web**: no hay
  forma de comprobar quién es miembro. Quien lo quiera, que lo compre en el
  centro.
- **Códigos de las tarjetas regalo.** Cada tarjeta vendida se numera sola
  cuando el banco confirma el cobro: `27/0001`, `27/0002`… El código llega en
  el email del pedido y queda en la tabla `tienda_bono`. Es lo que hay que
  escribir en la tarjeta y lo que el cliente da en el centro. Para marcar una
  como usada: `update tienda_bono set canjeado_en = now() where codigo = '27/0001';`
  Para ver las que faltan por usar:
  `select codigo, nombre, emitido_en from tienda_bono where canjeado_en is null order by codigo;`
  La serie sale de `tienda_ajuste.bono_serie` (ahora `27`); cambiarla a `28`
  empieza otra vez en 0001 sin pisar las anteriores.
- **Validez de cada bono**: va en `tienda_producto.detalle`, que es la letra
  pequeña que se lee bajo el precio ("Sesiones de 45-60 min · 6 meses para
  usarlo"). Si alguno no cuadra, se cambia ahí:
  `update tienda_producto set detalle = '…' where id = 'fisio-consulta-10';`
  `tienda_ajuste.bono_validez` sigue vacío: es para una frase general, por si
  algún día hace falta además de la de cada bono.
- **Pedidos que se pagan al recoger.** Son los que llegan con
  `metodo = 'centro'`. Se guardan en estado `reservado`: la ropa ya está
  apartada y la tarjeta regalo ya tiene número, pero el dinero no está
  cobrado. El email del pedido llega con el asunto «Reserva … (paga al
  recoger)». Cuando la persona pasa por el centro y paga:

  ```sql
  update tienda_pedido set estado = 'pagado', pagado_en = now()
   where ref = 'ABAY-XXXXXX';
  ```

  Si no aparece nadie, `estado = 'anulado'` y devolver a mano las unidades
  a `tienda_stock` si era ropa. Para ver las que están sin cobrar:

  ```sql
  select ref, nombre, telefono, total_cent, creado_en
    from tienda_pedido where estado = 'reservado' order by creado_en;
  ```
- Para cerrar la tienda un rato:
  `update tienda_ajuste set valor = 'no' where clave = 'pedidos_abiertos';`

## Devoluciones

Se hacen desde la consola del TPV con la **Referencia** que guarda
`tienda_pedido.ceca_referencia`. No hace falta tocar código.

## Tarjeta y Bizum, apagados (23 dic 2026)

El TPV de Cecabank responde **"ERROR AL CALCULAR FIRMA"** a la petición de
compra, antes de pedir los datos de la tarjeta. Nadie puede pagar con tarjeta
ni con Bizum, así que en el carrito solo se ofrece **al recoger**.

El código del banco está entero y verificado contra el manual oficial 8.21
(apartado 5, opción `Cifrado=SHA2`): el ejemplo resuelto del manual sale
idéntico con `_compartido/ceca.ts`. Tampoco es la `Descripcion` — enviando el
formulario sin ese campo da el mismo error — ni los identificadores, porque la
pantalla del banco muestra "ABAYPERFORMANCE" y el logo de la entidad.

**Causa, encontrada el 23 dic 2026 en la consola del TPV**: Cecabank ha
cambiado el sistema (Boletín de Seguridad 0525_001, avisado en la propia
consola). Son dos cosas:

1. **Clave de 8 → 32 caracteres.** La nueva está en la consola, en
   Configuración, campo "Nueva clave de encriptación". La de 8 que teníamos
   guardada ya no vale.
2. **Firma SHA2 → HMAC.** La consola da como fecha límite el 31 de diciembre
   de 2026.

Las dos cosas están ya implementadas aquí (ver abajo). Lo único que falta es
pegar la clave nueva en el secreto `CECA_CLAVE`.

Para volver a encenderlo: descomentar los dos `<label class="opt">` de tarjeta
y Bizum en `src/index.template.html` (busca "APAGADOS A PROPÓSITO"), quitarle
el `checked` a la opción `centro`, devolver la tira a "Pago con tarjeta, Bizum
o al recoger.", dejar `metodoElegido()` por defecto en `'tarjeta'` y revisar el
apartado 4 de las condiciones en `src/paginas.py`.

## Los dos algoritmos de firma

`_compartido/ceca.ts` sabe firmar de las dos maneras, y se elige con el
secreto `CECA_CIFRADO` sin tocar código:

| `CECA_CIFRADO` | Qué hace | Clave que necesita |
|---|---|---|
| `SHA2` (por defecto) | SHA-256 de la cadena, en hexadecimal | la de 8 **o** la de 32 |
| `HMAC` | la firma nueva del boletín, en base64 | solo la de 32 |

El HMAC se calcula en tres pasos, tal y como lo describe el boletín:

1. Se saca una clave distinta **para cada operación**: se descodifica la clave
   del comercio de base64 y con ella se cifra el número de operación en
   3DES-CBC, sin relleno, con vector inicial de ceros y los datos rellenos con
   ceros hasta un múltiplo de 8.
2. HMAC-SHA256 de la cadena de siempre con esa clave de operación.
3. El resultado, en base64.

El 3DES va por `node:crypto` (`createCipheriv("des-ede3-cbc", …)`), porque la
criptografía del navegador no lo trae.

**El aviso on-line sigue en SHA-256** aunque la petición vaya en HMAC. Lo dice
el boletín expresamente: así la firma de ida no se puede reutilizar en la de
vuelta. O sea que `avisoEsAutentico()` no cambia.

Los ejemplos resueltos de la documentación oficial están en
`_pruebas/ceca_test.ts` y se comprueban con:

```
deno test --allow-env _pruebas/ceca_test.ts
```

Orden para encenderlo cuando se tenga la clave nueva:

1. Meter la clave de 32 en `CECA_CLAVE`.
2. Dejar `CECA_CIFRADO` en `SHA2` y probar. Si cobra, ya está arreglado.
3. Poner `CECA_CIFRADO=HMAC` y volver a probar, que es lo que exige el boletín.

Cómo se comprueba si el TPV funciona, **sin pagar nada**: creas un pedido con
`curl` contra `crear-pedido` (metodo `tarjeta`), coges el `action` y los
`campos` que devuelve, los metes en un formulario HTML que se autoenvía, lo
sirves en `localhost` y lo abres en un navegador de verdad (la pasarela tiene
protección antibots y con `curl` solo se recibe el cargador de JavaScript). El
pedido queda en `pendiente` y no se cobra nada.

## El email de aviso

Cada pedido avisa por email a ABAY desde `_compartido/email.ts`, que usan las
dos funciones: `aviso-pago` cuando el banco confirma un cobro y `crear-pedido`
cuando el pedido se paga al recoger. Se manda con
`avisarPorEmailEnSegundoPlano()`, que envuelve el envío en
`EdgeRuntime.waitUntil()`: sin eso Supabase puede cortar la función en cuanto
devuelve la respuesta y el email no llegaría nunca.

Hace falta el proveedor **Resend** (plan gratuito) y tres secretos:

| Secreto | Valor | Estado |
|---|---|---|
| `EMAIL_AVISOS` | `abay@abay.es` (varias direcciones separadas por coma) | puesto |
| `EMAIL_REMITE` | `ABAY Performance Center <onboarding@resend.dev>` | puesto |
| `RESEND_API_KEY` | la clave de la cuenta de Resend | **falta** |

Si falta cualquiera de los tres, no se manda nada y el pedido se guarda igual:
nunca se pierde una venta por culpa del email.

**Cuidado con `onboarding@resend.dev`**: es el remitente de pruebas de Resend y
solo entrega al email con el que se registró la cuenta. Sirve para empezar sin
tocar DNS, pero solo llega a esa dirección; a cualquier otra, Resend devuelve
403. Para mandar a varias direcciones (p. ej. también a Alex) hay que verificar
`abayperformance.com` en resend.com/domains, añadir los registros DNS que
indique y cambiar `EMAIL_REMITE` a algo como
`ABAY Performance Center <tienda@abayperformance.com>`.

Si Resend rechaza un envío, queda en los logs de la función como
`Resend rechazó el aviso de <REF>: <código> <respuesta>`.

El texto del aviso se puede probar sin mandar nada ni tocar la base de datos:
se importa `avisarPorEmail` en un script de Deno, se suplanta `globalThis.fetch`
y se le pasa un cliente falso.

**Pendiente:** el comprador no recibe ningún email, y el apartado 3 de las
condiciones dice que el contrato se formaliza con el email de confirmación del
pedido. Hay que mandarle también a él su confirmación (y, si ha comprado un bono
regalo, su código). Eso exige verificar el dominio antes, porque
`onboarding@resend.dev` no puede escribir a clientes.
