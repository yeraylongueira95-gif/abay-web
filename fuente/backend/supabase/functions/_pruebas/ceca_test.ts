// =====================================================================
//  Comprueba que calculamos las firmas del TPV igual que Cecabank.
//
//  Los tres ejemplos están copiados de la documentación oficial:
//  el manual de integración 8.21 (clave vieja de 8) y el Boletín de
//  Seguridad 0525_001 (clave nueva de 32, y el algoritmo HMAC).
//
//  Se ejecuta con:  deno test --allow-env _pruebas/ceca_test.ts
// =====================================================================
function assertEquals(a: unknown, b: unknown) {
  if (a !== b) throw new Error(`esperaba\n  ${b}\npero salió\n  ${a}`);
}
import { firmaHmac, formularioCompra, sha256hex } from "../_compartido/ceca.ts";

Deno.test("SHA2 — ejemplo del manual 8.21 (clave de 8)", async () => {
  const cadena =
    "99888888" + "111950028" + "0000554052" + "00000003" + "123" +
    "500" + "978" + "2" + "SHA2" +
    "http://www.ceca.es" + "http://www.ceca.es";
  assertEquals(
    await sha256hex(cadena),
    "2b7f686593f1a424c510321e4bc354d21924e02e980a90f4d46c41f92a06f5a9",
  );
});

Deno.test("SHA2 — la cadena suelta del manual", async () => {
  assertEquals(
    await sha256hex("El coche amarillo"),
    "91a736731a4281666fa562ed7eb5e7dbe451f92c7d973c307bc060959d6b1012",
  );
});

Deno.test("HMAC — ejemplo del boletín de seguridad (clave de 32)", async () => {
  const clave = "Z48OA99MNE7EZCR8RCR2EO8FQ2C0LD25";
  const numOperacion = "7409673261642545000";
  const cadena =
    clave + "100000072" + "0000554000" + "00000003" + numOperacion +
    "100" + "978" + "2" + "HMAC" +
    "https://ceca.es" + "https://ceca.es";
  assertEquals(
    await firmaHmac(clave, cadena, numOperacion),
    "cvQW/S1pwDvz2xTLrk2HbB1AxSZuFzlJ0z0DyZB0rRM=",
  );
});

Deno.test("formularioCompra manda Cifrado=HMAC y la firma en base64", async () => {
  const { campos } = await formularioCompra(
    {
      clave: "Z48OA99MNE7EZCR8RCR2EO8FQ2C0LD25",
      merchantId: "100000072",
      acquirerBin: "0000554000",
      terminalId: "00000003",
    },
    "pruebas",
    {
      numOperacion: "7409673261642545000",
      importeCent: 100,
      urlOk: "https://ceca.es",
      urlNok: "https://ceca.es",
      cifrado: "HMAC",
    },
  );
  assertEquals(campos.Cifrado, "HMAC");
  assertEquals(campos.Firma, "cvQW/S1pwDvz2xTLrk2HbB1AxSZuFzlJ0z0DyZB0rRM=");
});

Deno.test("formularioCompra sigue firmando en SHA2 si no se le pide otra cosa", async () => {
  const { campos } = await formularioCompra(
    {
      clave: "99888888",
      merchantId: "111950028",
      acquirerBin: "0000554052",
      terminalId: "00000003",
    },
    "pruebas",
    {
      numOperacion: "123",
      importeCent: 500,
      urlOk: "http://www.ceca.es",
      urlNok: "http://www.ceca.es",
    },
  );
  assertEquals(campos.Cifrado, "SHA2");
  assertEquals(
    campos.Firma,
    "2b7f686593f1a424c510321e4bc354d21924e02e980a90f4d46c41f92a06f5a9",
  );
});
