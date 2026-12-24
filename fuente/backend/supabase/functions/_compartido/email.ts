// =====================================================================
//  Los dos emails de un pedido.
//
//  1. El aviso al centro, para que alguien lo prepare. Lleva los datos
//     del cliente y el código de las tarjetas regalo.
//  2. La confirmación al cliente. El punto 3 de las condiciones de
//     compra dice que el contrato queda formalizado cuando la recibe,
//     así que no es un detalle: es parte de lo que prometemos.
//
//  Los manda quien se entera del pedido: aviso-pago cuando el banco
//  confirma un cobro, y crear-pedido cuando se paga al recoger (ahí no
//  hay banco que avise).
//
//  Son opcionales: si no están los secretos RESEND_API_KEY, EMAIL_AVISOS
//  y EMAIL_REMITE, no se manda nada y el pedido queda igualmente guardado.
// =====================================================================
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const euros = (c: number) => (c / 100).toFixed(2).replace(".", ",") + " €";

const DIRECCION = "C/ Pedro Galán Calvete, 9, 15002 A Coruña";
const WHATSAPP = "624 852 324";
const WEB = "https://abayperformance.com";

//  Las partes opcionales (notas, regalos, envío) dejan huecos vacíos
//  cuando no hay nada que poner: se quedan en una sola línea en blanco.
const limpiar = (lineas: string[]) => lineas.join("\n").replace(/\n{3,}/g, "\n\n").trim();

type Envio = { para: string[]; responder: string; asunto: string; texto: string };

// ---------------------------------------------------------------------
//  El envío en sí. Devuelve si salió, y deja dicho en el log qué pasó:
//  un pedido sin aviso es un pedido que nadie prepara, y un cliente sin
//  confirmación es una promesa incumplida.
// ---------------------------------------------------------------------
async function enviar(clave: string, remite: string, e: Envio, que: string, ref: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${clave}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: remite,
      to: e.para,
      reply_to: e.responder,
      subject: e.asunto,
      text: e.texto,
    }),
  });

  //  El cuerpo del error no lleva datos del cliente.
  if (!res.ok) {
    console.error(`Resend rechazó ${que} de ${ref}: ${res.status} ${await res.text()}`);
    return false;
  }
  //  El id que devuelve Resend es lo que permite buscar ese envío en su
  //  panel si algún día un correo no aparece en el buzón.
  const datos = await res.json().catch(() => null) as { id?: string } | null;
  console.log(`${que} de ${ref} enviado, id ${datos?.id ?? "sin id"}`);
  return true;
}

// ---------------------------------------------------------------------
//  Lee el pedido entero una sola vez: lo necesitan los dos correos.
// ---------------------------------------------------------------------
async function leerPedido(db: SupabaseClient, ref: string) {
  const { data: pedido } = await db.from("tienda_pedido").select("*").eq("ref", ref).single();
  if (!pedido) return null;
  const { data: lineas } = await db.from("tienda_linea").select("*").eq("pedido_id", pedido.id);
  //  Los bonos regalo salen numerados de apuntar_pedido. El código es lo
  //  que hay que escribir en la tarjeta: es como se reconoce cuando la
  //  presentan en el centro. La tarjeta no lleva precio.
  const { data: bonos } = await db.from("tienda_bono")
    .select("codigo, nombre").eq("pedido_id", pedido.id).order("codigo");

  const detalle = (lineas ?? [])
    .map((l) => `- ${l.unidades} x ${l.nombre}${l.talla !== "U" ? " (talla " + l.talla + ")" : ""} — ${euros(l.precio_cent * l.unidades)}`)
    .join("\n");

  return { pedido, bonos: bonos ?? [], detalle, alRecoger: pedido.metodo === "centro" };
}

// ---------------------------------------------------------------------
//  1. El aviso al centro.
// ---------------------------------------------------------------------
export function avisoAlCentro(
  p: NonNullable<Awaited<ReturnType<typeof leerPedido>>>,
  destino: string,
): Envio | null {
  const { pedido, bonos, detalle, alRecoger } = p;

  const regalos = bonos.length === 0 ? "" : [
    "",
    "TARJETAS REGALO DE ESTE PEDIDO",
    ...bonos.map((b) => `- ${b.codigo} — ${b.nombre}`),
    "Escribe el código en la tarjeta. La tarjeta no lleva precio.",
  ].join("\n");

  //  Varias direcciones separadas por coma. Se limpian los espacios, que si
  //  no Resend rechaza el envío entero por una dirección con un espacio
  //  delante (" avisos@abay.es" no es una dirección válida para su API).
  const para = destino.split(",").map((d) => d.trim()).filter(Boolean);
  if (para.length === 0) {
    console.error("EMAIL_AVISOS no tiene ninguna dirección válida");
    return null;
  }

  return {
    para,
    //  Responder al aviso escribe al cliente, que es lo que hace falta
    //  cuando algo no cuadra con su pedido.
    responder: pedido.email,
    asunto: alRecoger
      ? `Reserva ${pedido.ref} — ${euros(pedido.total_cent)} (paga al recoger)`
      : `Pedido ${pedido.ref} — ${euros(pedido.total_cent)}`,
    texto: limpiar([
      alRecoger
        ? `Reserva ${pedido.ref} — RESERVADO, SE PAGA AL RECOGER`
        : `Pedido ${pedido.ref} — PAGADO`,
      "",
      detalle,
      pedido.envio_cent ? `- Envío — ${euros(pedido.envio_cent)}` : "- Recogida en el centro",
      `TOTAL: ${euros(pedido.total_cent)}`,
      regalos,
      "",
      `${pedido.nombre} · ${pedido.email} · ${pedido.telefono}`,
      pedido.entrega === "envio"
        ? `Envío a: ${pedido.direccion}, ${pedido.cp} ${pedido.poblacion} (${pedido.provincia})`
        : "Recoge en el centro",
      pedido.notas ? `Notas: ${pedido.notas}` : "",
      "",
      alRecoger
        ? "COBRAR EN EL MOSTRADOR cuando venga a recogerlo."
        : `Referencia de Cecabank: ${pedido.ceca_referencia ?? "-"}`,
    ]),
  };
}

// ---------------------------------------------------------------------
//  2. La confirmación al cliente.
//
//  No lleva el código de las tarjetas regalo a propósito: ese código es
//  lo que identifica la tarjeta en el mostrador y se entrega en mano,
//  escrito en la tarjeta física. Mandarlo por correo sería repartir dos
//  veces lo mismo.
// ---------------------------------------------------------------------
export function confirmacionAlCliente(
  p: NonNullable<Awaited<ReturnType<typeof leerPedido>>>,
  responder: string,
): Envio | null {
  const { pedido, bonos, detalle, alRecoger } = p;
  if (!pedido.email) return null;

  const comoPago = alRecoger
    ? "Lo pagas en el centro cuando vengas a recogerlo."
    : pedido.metodo === "bizum"
      ? "Ya está pagado con Bizum."
      : "Ya está pagado con tarjeta.";

  const entrega = pedido.entrega === "envio"
    ? [
      "ENVÍO",
      `${pedido.direccion}, ${pedido.cp} ${pedido.poblacion} (${pedido.provincia})`,
      "Te escribimos en cuanto salga.",
    ]
    : [
      "RECOGIDA",
      DIRECCION,
      `Te avisamos cuando esté listo. Trabajamos con cita previa: escríbenos por WhatsApp al ${WHATSAPP} y concretamos cuándo pasas.`,
    ];

  return {
    para: [pedido.email],
    //  Si el cliente responde, la respuesta tiene que llegar al centro,
    //  no al buzón del remitente automático.
    responder,
    asunto: alRecoger
      ? `Tu reserva ${pedido.ref} está guardada — ABAY Performance Center`
      : `Tu pedido ${pedido.ref} está confirmado — ABAY Performance Center`,
    texto: limpiar([
      `Hola ${pedido.nombre.split(" ")[0]}:`,
      "",
      alRecoger
        ? "Tenemos tu reserva guardada. Gracias por confiar en nosotros."
        : "Hemos recibido tu pedido. Gracias por confiar en nosotros.",
      "",
      alRecoger ? `RESERVA ${pedido.ref}` : `PEDIDO ${pedido.ref}`,
      detalle + (pedido.envio_cent ? `\n- Envío — ${euros(pedido.envio_cent)}` : ""),
      `TOTAL: ${euros(pedido.total_cent)}`,
      comoPago,
      "",
      ...entrega,
      "",
      bonos.length === 0
        ? ""
        : bonos.length === 1
          ? "Tu tarjeta regalo te la damos en mano, ya preparada."
          : "Tus tarjetas regalo te las damos en mano, ya preparadas.",
      "",
      "Con este correo tu pedido queda confirmado. Las condiciones de compra",
      `están en ${WEB}/condiciones/ y el derecho de desistimiento en`,
      `${WEB}/desistimiento/`,
      "",
      "Si algo no cuadra, responde a este correo y lo vemos.",
      "",
      "ABAY Performance Center",
      DIRECCION,
      `WhatsApp ${WHATSAPP} · ${WEB}`,
    ]),
  };
}

// ---------------------------------------------------------------------
//  Manda los dos correos de un pedido.
// ---------------------------------------------------------------------
export async function avisarPorEmail(db: SupabaseClient, ref: string) {
  const clave = Deno.env.get("RESEND_API_KEY");
  const destino = Deno.env.get("EMAIL_AVISOS");
  const remite = Deno.env.get("EMAIL_REMITE");
  if (!clave || !destino || !remite) return;

  const p = await leerPedido(db, ref);
  if (!p) return;

  const centro = avisoAlCentro(p, destino);
  if (centro) await enviar(clave, remite, centro, "el aviso", ref);

  //  La confirmación va después y aparte: si el correo del cliente está
  //  mal escrito y Resend lo rechaza, el aviso al centro ya salió.
  const cliente = confirmacionAlCliente(p, centro?.para[0] ?? destino.split(",")[0].trim());
  if (cliente) await enviar(clave, remite, cliente, "la confirmación", ref);
}

// ---------------------------------------------------------------------
//  Manda los dos correos sin hacer esperar a quien llamó, pero pidiéndole al
//  runtime que no mate la función hasta que termine. Sin esto, Supabase
//  puede cortar la petición en cuanto se devuelve la respuesta y el email
//  no llega nunca: es trabajo que sigue vivo después del `return`.
// ---------------------------------------------------------------------
export function avisarPorEmailEnSegundoPlano(db: SupabaseClient, ref: string) {
  const tarea = avisarPorEmail(db, ref)
    .catch((e) => console.error(`aviso por email de ${ref}`, e));
  const rt = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(tarea);
  return tarea;
}
