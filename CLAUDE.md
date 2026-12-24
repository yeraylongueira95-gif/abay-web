# Web de ABAY Performance Center

Web estática en GitHub Pages, con una tienda cuyo servidor son dos funciones de
Supabase y el TPV de Cecabank. El código, los textos y los commits van en español.

## Antes de tocar nada

- **`main` es producción.** Cada push a `main` publica la web. Trabaja en una
  rama y no publiques sin que te lo pidan.
- **El original está fuera del repositorio**, en `../src` y `../sitio`. Los
  scripts de publicación copian esas carpetas encima de `repo/fuente` y de la
  raíz. Un cambio hecho solo aquí se pierde en la siguiente publicación.
- `index.html` y las páginas legales son **generados**: se editan
  `fuente/index.template.html`, `fuente/hero.html` y `fuente/paginas.py`.
- El repositorio es **público**. Nada de claves, datos de clientes ni fallos de
  seguridad sin resolver, tampoco en documentos o commits.

## Construir

`python3 src/build.py` desde la carpeta que contiene `src/` y `sitio/`.
No funciona desde este repositorio.

## Comprobar

Usa la skill `verify` después de cada cambio. La tienda en local es la real:
no confirmes pedidos.

## Principios

- `docs/PRODUCT.md`: para quién es y qué se vende.
- `docs/DESIGN.md`: aspecto y tono.
- `docs/SECURITY.md`: qué se protege. Léelo antes de tocar `fuente/backend`.
- `fuente/backend/README.md`: montaje y operación de la tienda.
