// =====================================================================
//  Aviso por email de un pedido.
//
//  Lo usan las dos funciones: aviso-pago cuando el banco confirma un
//  cobro, y crear-pedido cuando el pedido se paga al recoger (ahí no
//  hay banco que avise, así que el email lo manda ella misma).
//
//  Es opcional: si no están los secretos RESEND_API_KEY, EMAIL_AVISOS y
//  EMAIL_REMITE, no se manda nada y el pedido queda igualmente guardado.
// =====================================================================
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const euros = (c: number) => (c / 100).toFixed(2).replace(".", ",") + " €";

export async function avisarPorEmail(db: SupabaseClient, ref: string) {
  const clave = Deno.env.get("RESEND_API_KEY");
  const destino = Deno.env.get("EMAIL_AVISOS");
  const remite = Deno.env.get("EMAIL_REMITE");
  if (!clave || !destino || !remite) return;

  const { data: pedido } = await db.from("tienda_pedido").select("*").eq("ref", ref).single();
  if (!pedido) return;
  const { data: lineas } = await db.from("tienda_linea").select("*").eq("pedido_id", pedido.id);

  //  Los bonos regalo salen numerados de apuntar_pedido. El código es lo
  //  que hay que escribir en la tarjeta: es como se reconoce cuando la
  //  presentan en el centro. La tarjeta no lleva precio.
  const { data: bonos } = await db.from("tienda_bono")
    .select("codigo, nombre").eq("pedido_id", pedido.id).order("codigo");

  const detalle = (lineas ?? [])
    .map((l) => `- ${l.unidades} x ${l.nombre}${l.talla !== "U" ? " (talla " + l.talla + ")" : ""} — ${euros(l.precio_cent * l.unidades)}`)
    .join("\n");

  const regalos = (bonos ?? []).length === 0 ? "" : [
    "",
    "TARJETAS REGALO DE ESTE PEDIDO",
    ...(bonos ?? []).map((b) => `- ${b.codigo} — ${b.nombre}`),
    "Escribe el código en la tarjeta. La tarjeta no lleva precio.",
  ].join("\n");

  const alRecoger = pedido.metodo === "centro";

  const texto = [
    alRecoger
      ? `Pedido ${pedido.ref} — RESERVADO, SE PAGA AL RECOGER`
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
      ? [
        "COBRAR EN EL MOSTRADOR. Cuando pague, marcarlo así:",
        `  update tienda_pedido set estado = 'pagado', pagado_en = now() where ref = '${pedido.ref}';`,
      ].join("\n")
      : `Referencia de Cecabank: ${pedido.ceca_referencia ?? "-"}`,
  ].join("\n");

  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${clave}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: remite,
      to: destino.split(","),
      reply_to: pedido.email,
      subject: alRecoger
        ? `Reserva ${pedido.ref} — ${euros(pedido.total_cent)} (paga al recoger)`
        : `Pedido ${pedido.ref} — ${euros(pedido.total_cent)}`,
      text: texto,
    }),
  });
}
