// =====================================================================
//  TPV Virtual de Cecabank — cálculo de firmas
//  Manual de integración 8.21 + Boletín de Seguridad 0525_001.
//
//  La cadena a firmar es la misma para los dos algoritmos:
//    clave + MerchantID + AcquirerBIN + TerminalID + Num_operacion +
//    Importe + TipoMoneda + Exponente + Referencia + Cifrado +
//    URL_OK + URL_NOK + Exencion_SCA + fechaTope
//
//  Lo que cambia es cómo se cifra:
//
//  · Cifrado = "SHA2"  (el de siempre)
//      SHA-256 de esa cadena, en hexadecimal y en minúsculas.
//      Vale con la clave vieja de 8 caracteres y con la nueva de 32.
//
//  · Cifrado = "HMAC"  (el nuevo, obligatorio según la consola)
//      1. Se saca una clave distinta para cada operación: se descodifica
//         la clave del comercio de base64 y con ella se cifra el número
//         de operación en 3DES-CBC, sin relleno, con vector inicial de
//         ceros y los datos rellenos con ceros hasta un múltiplo de 8.
//      2. HMAC-SHA256 de la cadena con esa clave de operación.
//      3. El resultado, en base64.
//      Solo funciona con la clave nueva de 32 caracteres.
//
//  Firma del aviso on-line que manda Cecabank:
//    clave + MerchantID + AcquirerBIN + TerminalID + Num_operacion +
//    Importe + TipoMoneda + Exponente + Referencia
//  (en el aviso, el Importe va relleno con ceros a la izquierda hasta 12)
//  El aviso SIGUE usando SHA-256 aunque la petición vaya en HMAC: lo dice
//  el boletín, y es a propósito, para que la firma de ida no se pueda
//  reutilizar en la de vuelta.
//
//  Los dos ejemplos resueltos del boletín se reproducen exactos con este
//  código; hay una prueba que lo comprueba en _pruebas/ceca_test.ts.
// =====================================================================
//  El 3DES se hace con node-forge: el runtime de Supabase no trae ese
//  cifrado en node:crypto ("Unknown cipher des-ede3-cbc"), aunque Deno de
//  escritorio sí. Es un cifrado viejo que aquí solo sirve para derivar la
//  clave de cada operación, tal y como manda el boletín de Cecabank.
import forge from "npm:node-forge@1.3.1";

export const ENTORNOS = {
  pruebas:    "https://tpv.ceca.es/tpvweb/tpv/compra.action",
  produccion: "https://pgw.ceca.es/tpvweb/tpv/compra.action",
} as const;

export type Entorno = keyof typeof ENTORNOS;

/** Algoritmo de firma de la petición. El aviso on-line siempre es SHA2. */
export type Cifrado = "SHA2" | "HMAC";

export function esCifrado(v: unknown): v is Cifrado {
  return v === "SHA2" || v === "HMAC";
}

export interface Comercio {
  clave: string;        // clave de cifrado — SOLO como secreto del servidor
  merchantId: string;   // 9
  acquirerBin: string;  // 10
  terminalId: string;   // 8
}

const bytes = (t: string) => new TextEncoder().encode(t);

/**
 * Describe la pinta de la clave SIN enseñarla, para poder decir qué está mal
 * cuando alguien pega en el secreto algo que no es solo la clave.
 */
function describirClave(v: string): string {
  const partes = [`tiene ${v.length} caracteres`];
  if (v !== v.trim()) partes.push("le sobran espacios al principio o al final");
  if (/\r|\n/.test(v)) partes.push("lleva saltos de línea");
  if (/\s/.test(v.trim())) partes.push("lleva espacios por dentro");
  if (/[:=]/.test(v)) partes.push("lleva dos puntos o un igual, como si fuera 'etiqueta: valor'");
  const limpia = v.replace(/[^A-Za-z0-9+/=]/g, "");
  if (limpia.length !== v.length) {
    partes.push(`quitando lo que no es base64 quedarían ${limpia.length}`);
  }
  return partes.join("; ");
}

/**
 * Clave de firma de una operación: la clave del comercio, descodificada de
 * base64, cifrando el número de operación en 3DES-CBC sin relleno, con
 * vector inicial de ceros. Los datos se rellenan con ceros hasta un
 * múltiplo de 8, que es lo que pide el cifrado por bloques.
 */
function claveDeOperacion(claveComercio: string, numOperacion: string): Uint8Array {
  //  Los errores de aquí dicen qué falla pero nunca enseñan la clave: si se
  //  cuela en un log, cualquiera que lo lea podría firmar cobros falsos.
  let clave: string;
  try {
    clave = atob(claveComercio);
  } catch {
    throw new Error(
      `CECA_CLAVE no vale para HMAC: ${describirClave(claveComercio)}. ` +
        "Hace falta la clave nueva de 32 caracteres de la consola, sola.",
    );
  }
  if (clave.length !== 24) {
    throw new Error(
      `CECA_CLAVE descodifica a ${clave.length} bytes y el 3DES necesita 24 ` +
        `(${describirClave(claveComercio)}). ` +
        "Revisa que sea la clave nueva de 32 caracteres, entera y sin espacios.",
    );
  }

  const faltan = (8 - (numOperacion.length % 8)) % 8;
  const datos = numOperacion + "\0".repeat(faltan);

  const cifrador = forge.cipher.createCipher("3DES-CBC", forge.util.createBuffer(clave));
  cifrador.start({ iv: forge.util.createBuffer("\0".repeat(8)) });
  cifrador.update(forge.util.createBuffer(datos));
  cifrador.finish(() => true);   // sin relleno: los datos ya son múltiplo de 8

  const salida: string = cifrador.output.getBytes();
  return Uint8Array.from(salida, (c: string) => c.charCodeAt(0));
}

/** Firma HMAC-SHA256 de la cadena, en base64. */
export async function firmaHmac(
  claveComercio: string,
  cadena: string,
  numOperacion: string,
): Promise<string> {
  //  Las copias son para que el buffer sea un ArrayBuffer normal, que es lo
  //  único que acepta crypto.subtle (no vale uno compartido).
  const material = new Uint8Array(claveDeOperacion(claveComercio, numOperacion)).buffer;
  const clave = await crypto.subtle.importKey(
    "raw",
    material,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const hash = await crypto.subtle.sign("HMAC", clave, new Uint8Array(bytes(cadena)).buffer);
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

export async function sha256hex(cadena: string): Promise<string> {
  const datos = new TextEncoder().encode(cadena);
  const hash = await crypto.subtle.digest("SHA-256", datos);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export interface Compra {
  numOperacion: string;
  importeCent: number;     // entero, en céntimos
  urlOk: string;
  urlNok: string;
  descripcion?: string;
  idioma?: string;         // 1 = español, 4 = gallego
  bizum?: boolean;         // va directo a Bizum sin pasar por la pantalla de tarjeta
  cifrado?: Cifrado;       // por defecto SHA2
}

/** Devuelve el ACTION y los campos ocultos del formulario que hay que enviar al TPV. */
export async function formularioCompra(
  c: Comercio,
  entorno: Entorno,
  compra: Compra,
): Promise<{ action: string; campos: Record<string, string> }> {
  const importe = String(Math.round(compra.importeCent));
  const tipoMoneda = "978";
  const exponente = "2";
  const cifrado: Cifrado = compra.cifrado ?? "SHA2";
  const referencia = "";
  const exencionSca = "";
  const fechaTope = "";

  const cadena =
    c.clave + c.merchantId + c.acquirerBin + c.terminalId +
    compra.numOperacion + importe + tipoMoneda + exponente +
    referencia + cifrado + compra.urlOk + compra.urlNok +
    exencionSca + fechaTope;

  const firma = cifrado === "HMAC"
    ? await firmaHmac(c.clave, cadena, compra.numOperacion)
    : await sha256hex(cadena);

  const campos: Record<string, string> = {
    MerchantID: c.merchantId,
    AcquirerBIN: c.acquirerBin,
    TerminalID: c.terminalId,
    Num_operacion: compra.numOperacion,
    Importe: importe,
    TipoMoneda: tipoMoneda,
    Exponente: exponente,
    URL_OK: compra.urlOk,
    URL_NOK: compra.urlNok,
    Pago_soportado: "SSL",
    Cifrado: cifrado,
    Idioma: compra.idioma ?? "1",
    Firma: firma,
  };
  if (compra.descripcion) campos.Descripcion = soloAscii(compra.descripcion).slice(0, 200);
  if (compra.bizum) campos.inicioBizum = "1";

  return { action: ENTORNOS[entorno], campos };
}

/** Comprueba la firma del aviso on-line. Tolera que el Importe venga o no relleno de ceros. */
export async function avisoEsAutentico(
  c: Comercio,
  datos: Record<string, string>,
): Promise<boolean> {
  const recibida = (datos.Firma ?? "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(recibida)) return false;

  const importe = (datos.Importe ?? "").trim();
  const variantes = new Set([
    importe,
    importe.padStart(12, "0"),
    importe.replace(/^0+/, "") || "0",
  ]);

  for (const imp of variantes) {
    const cadena =
      c.clave + (datos.MerchantID ?? "") + (datos.AcquirerBIN ?? "") +
      (datos.TerminalID ?? "") + (datos.Num_operacion ?? "") + imp +
      (datos.TipoMoneda ?? "") + (datos.Exponente ?? "") + (datos.Referencia ?? "");
    if (iguales(await sha256hex(cadena), recibida)) return true;
  }
  return false;
}

/** Comparación en tiempo constante, para no filtrar nada por el tiempo de respuesta. */
function iguales(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

/**
 * El TPV lee el formulario como ISO-8859-1, no como UTF-8: en sus avisos la
 * descripción sale como "Funcional Â· 1 sesiÃ³n". Como la descripción es solo
 * para que el comercio se entere de qué se ha vendido, se manda en ASCII puro:
 * se quitan las tildes y se cambian los símbolos raros por algo equivalente.
 */
export function soloAscii(t: string): string {
  return t
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")   // tildes fuera
    .replace(/[·•]/g, "-")
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/€/g, " EUR")
    .replace(/[^\x20-\x7E]/g, "")                      // lo que quede, fuera
    .replace(/\s+/g, " ")
    .trim();
}

/** Referencia del pedido: única, corta y sin caracteres raros (el TPV los prohíbe). */
export function nuevaReferencia(): string {
  const ahora = new Date();
  const dia =
    String(ahora.getUTCFullYear()).slice(2) +
    String(ahora.getUTCMonth() + 1).padStart(2, "0") +
    String(ahora.getUTCDate()).padStart(2, "0");
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const azar = Array.from(crypto.getRandomValues(new Uint8Array(6)))
    .map((n) => letras[n % letras.length]).join("");
  return "A" + dia + azar;          // p.ej. A261105KQ7F2M
}
