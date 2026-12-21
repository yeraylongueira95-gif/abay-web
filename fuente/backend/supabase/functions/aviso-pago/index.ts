// =====================================================================
//  POST /aviso-pago
//  Es la "comunicación on-line" de Cecabank: la llamada servidor a
//  servidor que avisa de que un pago se ha autorizado. Es la ÚNICA
//  fuente fiable de que un pedido está cobrado (la URL_OK depende de
//  que el cliente pulse ACEPTAR, así que no vale).
//
//  Hay que contestar en menos de 30 segundos con:
//    $*$OKY$*$   todo bien, pedido actualizado
//    $*$NOK$*$   no podemos servirlo -> Cecabank anula el cobro
// =====================================================================
import { createClient } from "jsr:@supabase/supabase-js@2";
import { avisoEsAutentico, type Comercio } from "../_compartido/ceca.ts";
import { avisarPorEmail } from "../_compartido/email.ts";

const OKY = "$*$OKY$*$";
const NOK = "$*$NOK$*$";
const responder = (t: string) =>
  new Response(t, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return responder(NOK);

  const comercio: Comercio = {
    clave:       Deno.env.get("CECA_CLAVE") ?? "",
    merchantId:  Deno.env.get("CECA_MERCHANT_ID") ?? "",
    acquirerBin: Deno.env.get("CECA_ACQUIRER_BIN") ?? "",
    terminalId:  Deno.env.get("CECA_TERMINAL_ID") ?? "",
  };
  if (!comercio.clave) { console.error("falta CECA_CLAVE"); return responder(NOK); }

  // Cecabank envía los campos como un formulario
  const datos: Record<string, string> = {};
  try {
    const tipo = req.headers.get("content-type") ?? "";
    if (tipo.includes("application/json")) {
      Object.assign(datos, await req.json());
    } else {
      const form = await req.formData();
      for (const [k, v] of form.entries()) datos[k] = String(v);
    }
  } catch (e) {
    console.error("aviso ilegible", e);
    return responder(NOK);
  }

  const ref = (datos.Num_operacion ?? "").trim();
  if (!ref) { console.error("aviso sin Num_operacion"); return responder(NOK); }

  if (!(await avisoEsAutentico(comercio, datos))) {
    console.error("firma del aviso incorrecta", { ref });
    return responder(NOK);
  }

  const importeCent = Number((datos.Importe ?? "").replace(/^0+/, "") || "0");
  if (!Number.isInteger(importeCent) || importeCent <= 0) {
    console.error("importe raro en el aviso", { ref, importe: datos.Importe });
    return responder(NOK);
  }

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  const { data: resultado, error } = await db.rpc("confirmar_pedido", {
    p_ref: ref, p_importe_cent: importeCent,
  });

  if (error) {
    console.error("fallo al confirmar", { ref, error });
    return responder(NOK);          // mejor anular el cobro que cobrarlo a ciegas
  }

  if (resultado !== "ok") {
    console.error("pedido no confirmado", { ref, resultado });
    return responder(NOK);
  }

  // datos del cobro, para reclamaciones y devoluciones desde la consola
  await db.from("tienda_pedido").update({
    ceca_referencia:     datos.Referencia ?? null,
    ceca_num_aut:        datos.Num_aut ?? null,
    ceca_tipo_operacion: datos.Tipo_operacion ?? null,
    ceca_final_pan:      datos.FinalPAN ?? null,
  }).eq("ref", ref);

  avisarPorEmail(db, ref).catch((e) => console.error("aviso por email", e));

  return responder(OKY);
});
