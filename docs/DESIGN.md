# Principios de diseño

El faro es la idea central: oscuridad, un haz cálido y mucho espacio. Sobrio y
físico, sin estética de gimnasio genérico.

## Lenguaje visual

- Fondo tinta `--ink` y texto hueso `--bone`. Las secciones `.light` invierten
  a papel `--paper`.
- Un solo acento: ámbar `--amber`, y `--amber-dk` sobre fondo claro.
- Space Grotesk (`--fd`) para titulares y texto; Space Mono (`--fm`) para
  etiquetas y datos.
- Usa las variables de `fuente/index.template.html`. No añadas colores ni
  tipografías sueltas.

## Reglas

1. **El móvil manda.** Todo se revisa a 375 px, sin desplazamiento horizontal.
2. **El movimiento acompaña.** Se respeta `prefers-reduced-motion` y las
   animaciones se paran cuando no se ven.
3. **Nada depende solo del hover.** En pantalla táctil tiene que haber
   alternativa.
4. **Accesible de serie.** Un `h1`, secciones con título, foco visible,
   contraste suficiente y texto alternativo real.
5. **Rápida.** Sin librerías ni recursos externos: fuentes e imágenes salen de
   nuestro dominio, en el tamaño que se muestran.
6. **Tono cercano y concreto.** Frases cortas, de tú, sin promesas de
   resultados ni afirmaciones médicas.
