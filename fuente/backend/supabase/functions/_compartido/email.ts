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
  ].join("\n")
    //  Las partes opcionales (notas, regalos, envío) dejan huecos vacíos
    //  cuando no hay nada que poner: se quedan en una sola línea en blanco.
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  //  Varias direcciones separadas por coma. Se limpian los espacios, que si
  //  no Resend rechaza el envío entero por una dirección con un espacio
  //  delante (" avisos@abay.es" no es una dirección válida para su API).
  const para = destino.split(",").map((d) => d.trim()).filter(Boolean);
  if (para.length === 0) {
    console.error("EMAIL_AVISOS no tiene ninguna dirección válida");
    return;
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${clave}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: remite,
      to: para,
      reply_to: pedido.email,
      subject: alRecoger
        ? `Reserva ${pedido.ref} — ${euros(pedido.total_cent)} (paga al recoger)`
        : `Pedido ${pedido.ref} — ${euros(pedido.total_cent)}`,
      text: texto,
    }),
  });

  //  Si Resend rechaza el envío hay que enterarse: un pedido sin aviso es un
  //  pedido que nadie prepara. El cuerpo del error no lleva datos del cliente.
  if (!res.ok) {
    console.error(`Resend rechazó el aviso de ${ref}: ${res.status} ${await res.text()}`);
    return;
  }
  //  El id que devuelve Resend es lo que permite buscar ese envío en su
  //  panel si algún día un aviso no aparece en el buzón.
  const datos = await res.json().catch(() => null) as { id?: string } | null;
  console.log(`aviso de ${ref} enviado a ${para.length} dirección(es), id ${datos?.id ?? "sin id"}`);
}

// ---------------------------------------------------------------------
//  Manda el aviso sin hacer esperar a quien llamó, pero pidiéndole al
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
