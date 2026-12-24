---
name: verify
description: Comprueba de principio a fin la web y la tienda de ABAY (firma del TPV, construcción, enlaces y repaso visual en el navegador). Usar después de cualquier cambio en fuente/ o en las páginas, y antes de dar algo por terminado o publicarlo.
---

# Verificar la web de ABAY

## 1. Comprobaciones automáticas

Desde la raíz del repositorio:

```bash
python3 .claude/skills/verify/scripts/verificar.py
```

Tiene que acabar en «Todo bien». Si algo falla, arregla la causa y repite.

## 2. Mirarlo en el navegador

Arranca `abay-repo` de `.claude/launch.json` (http://localhost:8777) y revisa
lo que haya cambiado, en escritorio y a 375 px de ancho:

Si responde 404 aunque `index.html` exista, macOS no deja a la app leer el
Escritorio. Lánzalo entonces desde la terminal, en la raíz del repositorio, y
páralo al acabar: `python3 -m http.server 8777 --bind 127.0.0.1`


- La portada termina su animación y se lee el logotipo.
- No hay errores en la consola ni desplazamiento horizontal.
- La tienda carga productos y precios. Se puede añadir y quitar del carrito.
- Si has tocado textos legales o de pago, abre también esas páginas.

## Límites: la tienda local es la de verdad

`localhost:8777` habla con la base de datos de producción.

- **No confirmes ningún pedido.** «Pagar al recoger» aparta stock, gasta un
  código de tarjeta regalo y manda un email al centro.
- Prueba el carrito hasta el paso anterior a confirmar y para ahí.
- No ejecutes `montar.sh`, `claves-tpv.sh`, `supabase db push` ni
  `supabase functions deploy` para verificar: cambian producción.

## 3. Contarlo

Di qué has comprobado, qué ha fallado y qué no has podido probar. Un pago real
con tarjeta o Bizum nunca queda verificado con estos pasos: dilo si el cambio
afecta al cobro.
