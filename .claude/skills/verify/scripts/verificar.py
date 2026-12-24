#!/usr/bin/env python3
"""Comprueba la web y la tienda de ABAY sin tocar nada publicado.

Uso:  python3 .claude/skills/verify/scripts/verificar.py

No hace pedidos, no escribe en la base de datos y no modifica el repositorio:
la web se reconstruye en una carpeta temporal y se compara con la publicada.
"""
import filecmp
import os
import re
import shutil
import subprocess
import sys
import tempfile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

REPO = Path(__file__).resolve().parents[4]
FUENTE = REPO / "fuente"
BACKEND = FUENTE / "backend"
FUNCIONES = BACKEND / "supabase" / "functions"
DOMINIOS = {"abayperformance.com", "www.abayperformance.com"}
NO_WEB = {".git", ".github", ".claude", "docs", "fuente", "CLAUDE.md",
          ".gitignore", ".nojekyll", "CNAME", ".DS_Store"}
# El icono sale de qlmanage/sips y puede variar entre versiones de macOS.
SIN_COMPARAR = {"apple-touch-icon.png"}

fallos = []


def resultado(nombre, errores):
    print(f"{'MAL ' if errores else 'OK  '} {nombre}")
    for e in errores:
        print(f"      {e}")
    if errores:
        fallos.append(nombre)


def orden(nombre, cmd, cwd):
    if not shutil.which(cmd[0]):
        return resultado(nombre, [f"falta el programa «{cmd[0]}»: no se ha podido comprobar"])
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True,
                       env={**os.environ, "NO_COLOR": "1"})
    resultado(nombre, (r.stdout + r.stderr).strip().splitlines()[-20:] if r.returncode else [])


def reconstruir():
    with tempfile.TemporaryDirectory() as t:
        t = Path(t)
        shutil.copytree(FUENTE, t / "src")
        shutil.copytree(REPO, t / "sitio", ignore=lambda d, n: (
            [x for x in n if x in NO_WEB] if Path(d) == REPO else []))
        r = subprocess.run([sys.executable, "src/build.py"], cwd=t, capture_output=True, text=True)
        if r.returncode:
            return resultado("la web se construye", (r.stdout + r.stderr).strip().splitlines()[-10:])
        resultado("la web se construye", [])
        distintos = []
        for f in sorted((t / "sitio").rglob("*")):
            rel = f.relative_to(t / "sitio")
            if f.is_file() and rel.name not in SIN_COMPARAR:
                if not (REPO / rel).exists() or not filecmp.cmp(f, REPO / rel, shallow=False):
                    distintos.append(f"{rel}: no coincide con lo que genera fuente/")
        resultado("lo publicado sale de fuente/", distintos)


class Enlaces(HTMLParser):
    def __init__(self):
        super().__init__()
        self.enlaces, self.ids = [], set()

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        self.enlaces += [a[k] for k in ("href", "src") if a.get(k)]
        if a.get("srcset"):
            self.enlaces += [p.split()[0] for p in a["srcset"].split(",") if p.strip()]


def enlaces():
    paginas = {}
    for f in REPO.rglob("*.html"):
        if f.relative_to(REPO).parts[0] not in NO_WEB:
            p = Enlaces()
            p.feed(f.read_text(encoding="utf-8"))
            paginas[f.resolve()] = p
    rotos = []
    for f, p in paginas.items():
        for url in p.enlaces:
            u = urlsplit(url)
            if u.scheme not in ("", "http", "https") or (u.netloc and u.netloc not in DOMINIOS):
                continue
            ruta = unquote(u.path)
            if not ruta:
                destino = REPO / "index.html" if u.netloc else f
            else:
                destino = REPO / ruta.lstrip("/") if ruta.startswith("/") else f.parent / ruta
            if destino.is_dir():
                destino /= "index.html"
            destino = destino.resolve()
            if not destino.exists():
                rotos.append(f"{f.relative_to(REPO)}: {url}")
            elif u.fragment and destino in paginas and u.fragment not in paginas[destino].ids:
                rotos.append(f"{f.relative_to(REPO)}: {url} (no existe ese id)")
    resultado(f"enlaces internos ({len(paginas)} páginas)", sorted(set(rotos)))


def secretos():
    r = subprocess.run(["git", "ls-files", "-co", "--exclude-standard"], cwd=REPO,
                       capture_output=True, text=True, check=True)
    patron = re.compile(r"\bre_[A-Za-z0-9]{8,}_?[A-Za-z0-9]{12,}|\bsb_secret_[A-Za-z0-9_-]{16,}"
                        r"|\bsbp_[a-f0-9]{30,}|\beyJ[\w-]{15,}\.eyJ[\w-]{15,}"
                        r"|postgres(?:ql)?://[^\s:@]+:[^\s@\[\]]+@")
    malos = []
    for n in r.stdout.splitlines():
        f = REPO / n
        if f.is_file() and f.stat().st_size < 2_000_000:
            for i, linea in enumerate(f.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                if patron.search(linea):
                    malos.append(f"{n}:{i}: parece una clave (no se muestra)")
    resultado("sin claves a la vista", malos)


orden("firma del TPV (manual)", ["node", "prueba-firma.mjs"], BACKEND)
orden("firma del TPV (SHA2 y HMAC)", ["deno", "test", "--allow-env", "_pruebas/ceca_test.ts"], FUNCIONES)
orden("tipos de las funciones", ["deno", "check", "crear-pedido/index.ts", "aviso-pago/index.ts"], FUNCIONES)
reconstruir()
enlaces()
secretos()
print(f"\n{len(fallos)} comprobaciones con fallos" if fallos else "\nTodo bien")
sys.exit(bool(fallos))
