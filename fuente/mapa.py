#!/usr/bin/env python3
"""
Dibuja el plano oscuro de la sección "Dónde estamos".

Las teselas vienen de OpenStreetMap (que es justo lo que la web ya acredita en
la esquina) y aquí se les da la vuelta al color: el plano de OSM es claro, así
que hay que convertirlo a oscuro sin perder las calles ni los nombres.

El resultado se centra en el punto real de ABAY y lleva un marcador pequeño,
para que se vea en qué calle está y no quede tapando dos a la vez.
"""
import math, os, urllib.request
from PIL import Image, ImageDraw, ImageFilter

UA = "abay-web-static-map/1.0 (one-off render for a small static site)"
AQUI = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(AQUI, "cache-osm")
os.makedirs(CACHE, exist_ok=True)

LAT, LON = 43.3814557, -8.4027813          # ABAY, según la ficha de Google Maps
ANCHO, ALTO = 1100, 820


# ---------------------------------------------------------------- teselas ---
def proy(lat, lon, z):
    n = 2 ** z
    r = math.radians(lat)
    return ((lon + 180.0) / 360.0 * n,
            (1.0 - math.log(math.tan(r) + 1.0 / math.cos(r)) / math.pi) / 2.0 * n)


def tesela(z, x, y):
    nombre = os.path.join(CACHE, f"{z}_{x}_{y}.png")
    if not os.path.exists(nombre):
        req = urllib.request.Request(f"https://tile.openstreetmap.org/{z}/{x}/{y}.png",
                                     headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=30) as r, open(nombre, "wb") as f:
            f.write(r.read())
    return Image.open(nombre).convert("RGB")


def mosaico(lat, lon, z, ancho, alto):
    """Devuelve el recorte y la posición en píxeles del centro pedido."""
    lado = 256
    cx, cy = proy(lat, lon, z)
    px, py = cx * lado - ancho / 2, cy * lado - alto / 2
    tx0, ty0 = int(px // lado), int(py // lado)
    tx1, ty1 = int((px + ancho) // lado), int((py + alto) // lado)
    lienzo = Image.new("RGB", ((tx1 - tx0 + 1) * lado, (ty1 - ty0 + 1) * lado))
    for tx in range(tx0, tx1 + 1):
        for ty in range(ty0, ty1 + 1):
            lienzo.paste(tesela(z, tx, ty), ((tx - tx0) * lado, (ty - ty0) * lado))
    dx, dy = px - tx0 * lado, py - ty0 * lado
    return lienzo.crop((int(round(dx)), int(round(dy)),
                        int(round(dx)) + ancho, int(round(dy)) + alto))


def metros_por_pixel(lat, z):
    return 156543.03392 * math.cos(math.radians(lat)) / (2 ** z)


def a_pixel(lat, lon, z, centro_lat, centro_lon, ancho, alto):
    """Dónde cae un punto dentro del recorte, en píxeles."""
    cx, cy = proy(centro_lat, centro_lon, z)
    x, y = proy(lat, lon, z)
    return (ancho / 2 + (x - cx) * 256, alto / 2 + (y - cy) * 256)


# ----------------------------------------------------------------- color ---
#  El plano claro de OSM tiene las calles casi blancas, el fondo crema, los
#  edificios un poco más oscuros y las letras negras. Para la versión oscura
#  cada uno de esos niveles se lleva a su tono, y las letras se invierten.
NIVELES = [
    (0,   (210, 214, 220)),   # letras negras  -> gris claro
    (120, (168, 174, 182)),   # letras grises  -> gris medio
    (178, (34,  38,  44)),    # bordes/edificios oscuros
    (212, (30,  34,  40)),    # edificios
    (236, (22,  25,  30)),    # fondo
    (247, (52,  58,  66)),    # calles menores
    (255, (74,  82,  92)),    # calles principales
]


def tabla():
    r, g, b = [], [], []
    for i in range(256):
        for k in range(len(NIVELES) - 1):
            a, c = NIVELES[k], NIVELES[k + 1]
            if a[0] <= i <= c[0]:
                t = 0 if c[0] == a[0] else (i - a[0]) / (c[0] - a[0])
                r.append(round(a[1][0] + t * (c[1][0] - a[1][0])))
                g.append(round(a[1][1] + t * (c[1][1] - a[1][1])))
                b.append(round(a[1][2] + t * (c[1][2] - a[1][2])))
                break
        else:
            r.append(NIVELES[-1][1][0]); g.append(NIVELES[-1][1][1]); b.append(NIVELES[-1][1][2])
    return r + g + b


def oscurecer(claro):
    gris = claro.convert("L")
    oscuro = Image.merge("RGB", (gris, gris, gris)).point(tabla())

    # El agua y las zonas verdes se reconocen por el color, no por el brillo.
    ancho, alto = claro.size
    px, po = claro.load(), oscuro.load()
    for y in range(alto):
        for x in range(ancho):
            r, g, b = px[x, y]
            if b > r + 18 and b > g + 8:                 # mar, ría, piscinas
                po[x, y] = (19, 24, 31)
            elif g > r + 12 and g > b + 14 and g > 150:  # parques, arbolado
                po[x, y] = (25, 30, 26)
    return oscuro


# -------------------------------------------------------------- marcador ---
def marcar(img, x, y):
    """
    Un punto pequeño con un halo corto.

    El plano de antes llevaba una mancha enorme que pisaba a la vez Pedro Galán
    Calvete y Ronda de Monte Alto, y por eso parecía que el centro estaba en la
    calle de abajo. Con el punto pequeño se ve en qué calle está.
    """
    halo = Image.new("L", img.size, 0)
    ImageDraw.Draw(halo).ellipse((x - 26, y - 26, x + 26, y + 26), fill=105)
    halo = halo.filter(ImageFilter.GaussianBlur(15))
    img.paste(Image.new("RGB", img.size, (226, 170, 86)), (0, 0), halo)

    d = ImageDraw.Draw(img, "RGBA")
    d.ellipse((x - 10, y - 10, x + 10, y + 10), fill=(9, 11, 14, 240))
    d.ellipse((x - 6,  y - 6,  x + 6,  y + 6),  fill=(243, 239, 231, 255))
    return img


# ------------------------------------------------------------------ main ---
def generar(destino):
    """Deja mapa-1100 y mapa-600 (jpg y avif) donde la web los espera."""
    Z = 17
    grande = marcar(oscurecer(mosaico(LAT, LON, Z, ANCHO, ALTO)),
                    *a_pixel(LAT, LON, Z, LAT, LON, ANCHO, ALTO))
    pequeno = grande.resize((600, round(600 * ALTO / ANCHO)), Image.LANCZOS)

    for img, ancho in ((grande, 1100), (pequeno, 600)):
        img.save(os.path.join(destino, f"mapa-{ancho}.jpg"), quality=86, optimize=True,
                 progressive=True)
        img.save(os.path.join(destino, f"mapa-{ancho}.avif"), quality=62)
        print(f"  mapa-{ancho}: {img.size[0]}x{img.size[1]}")


if __name__ == "__main__":
    import sys
    generar(sys.argv[1] if len(sys.argv) > 1 else AQUI)
