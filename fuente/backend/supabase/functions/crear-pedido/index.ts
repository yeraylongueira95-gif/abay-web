// =====================================================================
//  POST /crear-pedido
//  Recibe el carrito del navegador, vuelve a calcular el precio con los
//  datos de la base (NUNCA se fía del importe que manda el cliente),
//  guarda el pedido y devuelve el formulario firmado para el TPV.
//
//  Si se paga al recoger (metodo "centro") no hay TPV: el pedido se
//  apunta en el acto como "reservado" y se avisa por email al centro.
// =====================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { esCifrado, formularioCompra, nuevaReferencia, type Cifrado, type Comercio, type Entorno } from "../_compartido/ceca.ts";
import { avisarPorEmailEnSegundoPlano } from "../_compartido/email.ts";

const ORIGENES = [
  "https://abayperformance.com",
  "https://www.abayperformance.com",
  "http://localhost:8777",
];

const MAX_UNIDADES_PEDIDO = 10;
const MAX_POR_LINEA = 5;
//  Red de seguridad: los bonos nacen en la base con un precio de 1 céntimo
//  mientras no se sepa el real. Nada de ABAY cuesta menos de 1 €, así que
//  un precio por debajo de eso es un producto a medio configurar.
const PRECIO_MINIMO_CENT = 100;

function cors(origen: string | null) {
  const permitido = origen && ORIGENES.includes(origen) ? origen : ORIGENES[0];
  return {
    "Access-Control-Allow-Origin": permitido,
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const json = (cuerpo: unknown, estado: number, cab: HeadersInit) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...cab, "content-type": "application/json; charset=utf-8" },
  });

Deno.serve(async (req) => {
  const cab = cors(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cab });

  // GET: lo que la web necesita saber para pintar la tienda (precios, stock, envío)
  if (req.method === "GET") return await catalogo(cab);

  if (req.method !== "POST") return json({ error: "método no permitido" }, 405, cab);

  const comercio: Comercio = {
    clave:       Deno.env.get("CECA_CLAVE") ?? "",
    merchantId:  Deno.env.get("CECA_MERCHANT_ID") ?? "",
    acquirerBin: Deno.env.get("CECA_ACQUIRER_BIN") ?? "",
    terminalId:  Deno.env.get("CECA_TERMINAL_ID") ?? "",
  };
  const entorno = (Deno.env.get("CECA_ENTORNO") ?? "pruebas") as Entorno;
  //  SHA2 es el algoritmo de siempre; HMAC el que pide el boletín de
  //  seguridad de Cecabank y que solo funciona con la clave de 32
  //  caracteres. Se cambia con el secreto CECA_CIFRADO, sin tocar código.
  const cifradoEnv = Deno.env.get("CECA_CIFRADO");
  const cifrado: Cifrado = esCifrado(cifradoEnv) ? cifradoEnv : "SHA2";
  const web = Deno.env.get("WEB_URL") ?? "https://abayperformance.com";

  if (!comercio.clave || !comercio.merchantId || !comercio.acquirerBin || !comercio.terminalId) {
    console.error("faltan los secretos del TPV");
    return json({ error: "La tienda no está configurada todavía." }, 503, cab);
  }

  let cuerpo: Record<string, unknown>;
  try { cuerpo = await req.json(); }
  catch { return json({ error: "petición mal formada" }, 400, cab); }

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // ---------- ajustes ----------
  const { data: ajustes } = await db.from("tienda_ajuste").select("clave, valor");
  const ajuste = (k: string) => ajustes?.find((a) => a.clave === k)?.valor ?? null;
  if (ajuste("pedidos_abiertos") !== "si") {
    return json({ error: "La tienda está cerrada ahora mismo. Escríbenos por WhatsApp." }, 503, cab);
  }
  const envioCentConf = ajuste("envio_cent");
  const envioDisponible = envioCentConf !== null && envioCentConf !== "" && Number(envioCentConf) >= 0;

  // ---------- carrito ----------
  const lineasPedidas = Array.isArray(cuerpo.lineas) ? cuerpo.lineas as Array<Record<string, unknown>> : [];
  if (lineasPedidas.length === 0 || lineasPedidas.length > 10) {
    return json({ error: "El carrito está vacío." }, 400, cab);
  }

  const { data: productos } = await db.from("tienda_producto").select("*").eq("activo", true);
  const { data: stock } = await db.from("tienda_stock").select("*");
  if (!productos || !stock) return json({ error: "No se pudo leer el catálogo." }, 500, cab);

  const lineas: Array<{ producto_id: string; nombre: string; talla: string; unidades: number; precio_cent: number }> = [];
  let subtotal = 0;

  for (const l of lineasPedidas) {
    const id = String(l.producto ?? "");
    const talla = String(l.talla ?? "U").toUpperCase();
    const unidades = Number(l.unidades ?? 0);

    const prod = productos.find((p) => p.id === id);
    if (!prod) return json({ error: "Hay un producto que ya no está a la venta." }, 400, cab);
    if (!Number.isInteger(unidades) || unidades < 1 || unidades > MAX_POR_LINEA) {
      return json({ error: "Cantidad no válida." }, 400, cab);
    }
    if (prod.precio_cent < PRECIO_MINIMO_CENT) {
      console.error(`producto sin precio real: ${id} (${prod.precio_cent} cent)`);
      return json({ error: "Hay un producto que todavía no está a la venta." }, 400, cab);
    }
    //  Los bonos no llevan stock: no hay fila que mirar ni nada que descontar.
    if (!prod.ilimitado) {
      const fila = stock.find((s) => s.producto_id === id && s.talla === talla);
      if (!fila) return json({ error: `No tenemos la talla ${talla} de ${prod.nombre}.` }, 400, cab);
      if (fila.unidades < unidades) {
        return json({
          error: fila.unidades === 0
            ? `Se ha agotado la talla ${talla} de ${prod.nombre.toLowerCase()}.`
            : `Solo quedan ${fila.unidades} de ${prod.nombre.toLowerCase()} en talla ${talla}.`,
        }, 409, cab);
      }
    }
    if (lineas.some((x) => x.producto_id === id && x.talla === talla)) {
      return json({ error: "El carrito tiene líneas repetidas." }, 400, cab);
    }

    lineas.push({ producto_id: id, nombre: prod.nombre, talla, unidades, precio_cent: prod.precio_cent });
    subtotal += prod.precio_cent * unidades;
  }

  const totalUnidades = lineas.reduce((n, l) => n + l.unidades, 0);
  if (totalUnidades > MAX_UNIDADES_PEDIDO) {
    return json({ error: `Por pedido admitimos ${MAX_UNIDADES_PEDIDO} unidades como máximo.` }, 400, cab);
  }

  // ---------- cliente ----------
  const c = (cuerpo.cliente ?? {}) as Record<string, unknown>;
  const txt = (v: unknown, max = 120) => String(v ?? "").trim().slice(0, max);
  const nombre = txt(c.nombre, 80);
  const email = txt(c.email, 120).toLowerCase();
  const telefono = txt(c.telefono, 30);
  const entrega = cuerpo.entrega === "envio" ? "envio" : "recogida";
  const metodo = cuerpo.metodo === "bizum" || cuerpo.metodo === "centro"
    ? String(cuerpo.metodo)
    : "tarjeta";
  const alRecoger = metodo === "centro";

  if (nombre.length < 2) return json({ error: "Falta tu nombre." }, 400, cab);
  if (!/^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$/.test(email)) return json({ error: "El email no parece correcto." }, 400, cab);
  if (telefono.replace(/\D/g, "").length < 9) return json({ error: "El teléfono no parece correcto." }, 400, cab);
  if (cuerpo.acepta !== true) return json({ error: "Hay que aceptar las condiciones de compra." }, 400, cab);

  if (alRecoger && entrega === "envio") {
    return json({ error: "Si lo pagas al recoger, tiene que ser una recogida en el centro." }, 400, cab);
  }

  let envioCent = 0;
  let direccion = null, cp = null, poblacion = null, provincia = null;
  if (entrega === "envio") {
    if (!envioDisponible) {
      return json({ error: "Ahora mismo solo podemos preparar la recogida en el centro." }, 400, cab);
    }
    envioCent = Number(envioCentConf);
    direccion = txt(c.direccion, 160);
    cp = txt(c.cp, 5);
    poblacion = txt(c.poblacion, 80);
    provincia = txt(c.provincia, 60);
    if (direccion.length < 5) return json({ error: "Falta la dirección." }, 400, cab);
    if (!/^\d{5}$/.test(cp)) return json({ error: "El código postal tiene que ser de 5 cifras." }, 400, cab);
    if (poblacion.length < 2) return json({ error: "Falta la población." }, 400, cab);
    if (provincia.length < 2) return json({ error: "Falta la provincia." }, 400, cab);
  }

  const total = subtotal + envioCent;

  // ---------- freno a los pedidos en cadena ----------
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null;
  if (ip) {
    const desde = new Date(Date.now() - 10 * 60_000).toISOString();
    const { count } = await db.from("tienda_pedido")
      .select("id", { count: "exact", head: true })
      .eq("ip", ip).gte("creado_en", desde);
    if ((count ?? 0) >= 12) return json({ error: "Demasiados intentos. Prueba dentro de un rato." }, 429, cab);
  }

  // ---------- guardar ----------
  const ref = nuevaReferencia();
  const { data: pedido, error: errPedido } = await db.from("tienda_pedido").insert({
    ref, metodo, subtotal_cent: subtotal, envio_cent: envioCent, total_cent: total,
    entrega, nombre, email, telefono, direccion, cp, poblacion, provincia,
    notas: txt(c.notas, 500) || null, ip,
  }).select("id").single();

  if (errPedido || !pedido) {
    console.error("no se pudo guardar el pedido", errPedido);
    return json({ error: "No se pudo registrar el pedido. Inténtalo otra vez." }, 500, cab);
  }

  const { error: errLineas } = await db.from("tienda_linea")
    .insert(lineas.map((l) => ({ ...l, pedido_id: pedido.id })));
  if (errLineas) {
    console.error("no se pudieron guardar las líneas", errLineas);
    await db.from("tienda_pedido").delete().eq("id", pedido.id);
    return json({ error: "No se pudo registrar el pedido. Inténtalo otra vez." }, 500, cab);
  }

  // ---------- pago al recoger: ni banco ni formulario ----------
  //  Se aparta la mercancía y se numeran las tarjetas regalo igual que en
  //  un pedido cobrado, pero el pedido queda "reservado": el dinero se
  //  cobra en el mostrador.
  if (alRecoger) {
    const { data: resultado, error: errReserva } = await db.rpc("reservar_pedido", {
      p_ref: ref, p_importe_cent: total,
    });

    if (errReserva || resultado !== "ok") {
      console.error("no se pudo reservar", { ref, resultado, errReserva });
      await db.from("tienda_linea").delete().eq("pedido_id", pedido.id);
      await db.from("tienda_pedido").delete().eq("id", pedido.id);
      return json({
        error: resultado === "sin_stock"
          ? "Se acaba de agotar algo de tu cesta. Actualiza la tienda y vuelve a intentarlo."
          : "No se pudo guardar la reserva. Inténtalo otra vez.",
      }, 409, cab);
    }

    avisarPorEmailEnSegundoPlano(db, ref);
    return json({ ok: true, ref, total_cent: total, envio_cent: envioCent, al_recoger: true }, 200, cab);
  }

  // ---------- formulario firmado ----------
  const resumen = lineas.map((l) => `${l.unidades}x ${l.nombre}${l.talla !== "U" ? " " + l.talla : ""}`).join(", ");
  //  Si la firma no se puede calcular (clave mal puesta, algoritmo que el
  //  servidor no soporta...) hay que decirlo claro, no devolver un 500 mudo.
  let firmado;
  try {
    firmado = await formularioCompra(comercio, entorno, {
      numOperacion: ref,
      importeCent: total,
      urlOk: `${web}/pedido/gracias/`,
      urlNok: `${web}/pedido/error/`,
      descripcion: `ABAY ${ref}: ${resumen}`,
      bizum: metodo === "bizum",
      cifrado,
    });
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e);
    console.error(`no se pudo firmar el pedido ${ref} con cifrado ${cifrado}: ${motivo}`);
    return json({ error: "No se pudo conectar con el banco.", motivo }, 500, cab);
  }
  const { action, campos } = firmado;

  return json({ ok: true, ref, total_cent: total, envio_cent: envioCent, action, campos }, 200, cab);
});

// ---------------------------------------------------------------------
//  Catálogo público: precios, unidades que quedan y coste del envío.
//  No expone ningún dato de clientes ni de pedidos.
// ---------------------------------------------------------------------
async function catalogo(cab: HeadersInit) {
  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const [resProd, resStock, resAjustes] = await Promise.all([
    db.from("tienda_producto")
      .select("id, nombre, precio_cent, ilimitado, familia, servicio, sesiones, etiqueta, detalle, orden")
      .eq("activo", true).gte("precio_cent", PRECIO_MINIMO_CENT).order("orden"),
    db.from("tienda_stock").select("producto_id, talla, unidades"),
    db.from("tienda_ajuste").select("clave, valor"),
  ]);

  //  Si la base de datos no contesta (por ejemplo mientras el proyecto está
  //  despertando de una pausa), hay que decirlo. Antes se devolvía un catálogo
  //  vacío con ok:true, que la web interpretaba como "no queda nada en venta"
  //  y la vigilancia diaria daba por bueno. Un fallo tiene que parecer un fallo.
  const fallo = resProd.error ?? resStock.error ?? resAjustes.error;
  const productos = resProd.data;
  const stock = resStock.data;
  const ajustes = resAjustes.data;

  if (fallo || !productos || productos.length === 0) {
    return json({
      ok: false,
      error: "La tienda no está disponible ahora mismo. Vuelve a intentarlo en unos minutos.",
      detalle: fallo?.message ?? "el catálogo ha venido vacío",
    }, 503, { ...cab, "cache-control": "no-store" });
  }

  const ajuste = (k: string) => ajustes?.find((a) => a.clave === k)?.valor ?? null;
  const envio = ajuste("envio_cent");

  const porId: Record<string, {
    nombre: string; precio_cent: number; ilimitado: boolean;
    familia: string; servicio: string | null; sesiones: number | null;
    etiqueta: string | null; detalle: string | null;
  }> = {};
  for (const p of productos ?? []) {
    porId[p.id] = {
      nombre: p.nombre,
      precio_cent: p.precio_cent,
      ilimitado: p.ilimitado === true,
      familia: p.familia ?? "ropa",
      servicio: p.servicio ?? null,
      sesiones: p.sesiones ?? null,
      etiqueta: p.etiqueta ?? null,
      detalle: p.detalle ?? null,
    };
  }

  const porTalla: Record<string, Record<string, number>> = {};
  for (const s of stock ?? []) {
    if (!porId[s.producto_id]) continue;
    (porTalla[s.producto_id] ??= {})[s.talla] = s.unidades;
  }

  return json({
    ok: true,
    abierto: ajuste("pedidos_abiertos") === "si",
    envio_cent: envio === null || envio === "" ? null : Number(envio),
    envio_texto: ajuste("envio_texto"),
    bono_validez: ajuste("bono_validez"),
    productos: porId,
    stock: porTalla,
  }, 200, { ...cab, "cache-control": "public, max-age=30" });
}
