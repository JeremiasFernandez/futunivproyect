import re, struct, zlib, sys
from playwright.sync_api import sync_playwright

def png(w, h, rgb):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

open("/tmp/big.png", "wb").write(png(1200, 900, (200, 30, 30)))
errors = []
with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto("file:///home/claude/tuligaza/index.html")
    page.get_by_placeholder("Nombre del nuevo universo").fill("Imagenes")
    page.get_by_role("button", name="Crear universo").click()
    page.wait_for_url(re.compile(r"/teams"))
    page.get_by_role("button", name="Crear equipo").click()
    page.locator(".modal input[type=file]").set_input_files("/tmp/big.png")
    page.wait_for_selector(".modal .picker-preview img")
    src = page.locator(".modal .picker-preview img").get_attribute("src")
    dims = page.evaluate("""async (s) => { const i = new Image(); i.src = s; await i.decode(); return [i.width, i.height]; }""", src)
    print("imagen reducida a", dims, "tipo", src[:22])
    assert max(dims) <= 256
    page.locator(".modal input[type=text]").fill("Con Escudo")
    page.locator(".modal button[type=submit]").click()
    page.wait_for_url(re.compile(r"/members"))
    assert page.locator(".banner .crest img").count() == 1
    page.reload()
    page.wait_for_selector(".banner .crest img")
    print("escudo persiste tras recargar")
    b.close()
print("ERRORES:", errors or "ninguno")
sys.exit(1 if errors else 0)
