# Efectos, sonido y accesibilidad de la animación en Chromium real.
import sys, re, json
from playwright.sync_api import sync_playwright

URL = "file:///home/claude/tuligaza/index.html"
errors = []

def set_motion(page, motion):
    page.evaluate("m => localStorage.setItem('tuligaza-settings-v1', JSON.stringify({sound:true,volume:60,hover:false,motion:m}))", motion)
    page.reload()

def modal_submit(page):
    page.locator(".modal button[type=submit]").click()

with sync_playwright() as p:
    b = p.chromium.launch()

    # ---- Animaciones completas ----
    ctx = b.new_context(viewport={"width": 1100, "height": 800})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "ERR_" not in m.text and "fonts" not in m.text.lower() and errors.append(f"console: {m.text}"))
    page.goto(URL)
    set_motion(page, "full")
    assert page.evaluate("document.documentElement.dataset.motion") == "full"

    page.get_by_placeholder("Nombre del nuevo universo").fill("Efectos")
    page.get_by_role("button", name="Crear universo").click()
    page.wait_for_selector(".celebrate .celebrate-rays")
    assert page.locator("canvas.confetti").count() == 1, "debe haber confeti en modo completo"
    page.wait_for_timeout(700)
    page.screenshot(path="/tmp/fx_newgame.png")
    page.keyboard.press("Escape")
    page.wait_for_function("document.querySelectorAll('.celebrate').length === 0")
    page.wait_for_function("document.querySelectorAll('canvas.confetti').length === 0")

    page.wait_for_selector(".empty")
    page.get_by_role("button", name="Crear equipo").click()
    page.locator(".modal input[type=text]").fill("Independiente")
    modal_submit(page)
    page.wait_for_selector(".celebrate")
    page.wait_for_timeout(600)
    page.screenshot(path="/tmp/fx_newteam.png")
    page.click(".celebrate")  # un toque la cierra
    page.wait_for_function("document.querySelectorAll('.celebrate').length === 0")
    page.wait_for_selector(".achievement", timeout=4000)
    assert "PRIMER CLUB" in page.locator(".achievement").first.inner_text().upper()

    # Plantel completo + figuritas con animación de alta
    page.get_by_role("button", name="Agregar varios integrantes").click()
    page.locator(".modal textarea").fill("Uno\nDos\nTres")
    modal_submit(page)
    page.wait_for_selector(".member-card.is-new")
    page.get_by_role("button", name="Agregar miembro").click()
    page.locator(".modal input[type=text]").first.fill("Portero")
    page.locator(".modal select").select_option("arquero")
    modal_submit(page)
    page.wait_for_function("document.querySelectorAll('.achievement').length >= 1 && /PLANTEL COMPLETO/i.test(document.querySelector('#achievements').innerText)", timeout=5000)
    n = page.locator(".achievement:has-text('Plantel completo')").count()
    assert n == 1, f"el logro de plantel completo debe aparecer una sola vez (apareció {n})"
    page.wait_for_timeout(500)
    page.screenshot(path="/tmp/fx_members.png", full_page=True)

    # Fichaje desde agentes libres con celebración
    page.locator(".nav-transfers > summary").click()
    page.locator(".nav-transfers-options").get_by_role("link", name="Agentes libres").click()
    page.get_by_role("button", name="Nuevo agente libre").click()
    page.locator(".modal input[type=text]").first.fill("Libre Uno")
    page.locator(".modal select").select_option("delantero")
    modal_submit(page)
    page.wait_for_selector(".free-slot")
    page.get_by_role("button", name="Fichar", exact=True).click()
    page.locator(".modal select").select_option(label="Independiente")
    modal_submit(page)
    page.wait_for_selector(".celebrate .move-visual")
    assert "fichaje" in page.locator(".celebrate-kicker").text_content().lower()
    page.wait_for_timeout(700)
    page.screenshot(path="/tmp/fx_sign.png")
    page.keyboard.press("Escape")

    # Una figurita élite (solo para ver el estilo): se fuerza la clase
    page.get_by_role("link", name="Equipos", exact=True).first.click()
    page.locator(".team-card").first.click()
    page.get_by_role("link", name="Miembros").click()
    page.wait_for_selector(".member-card")
    page.evaluate("document.querySelector('.member-card').classList.add('is-elite')")
    page.wait_for_timeout(600)
    page.locator(".member-card").first.hover()
    page.wait_for_timeout(300)
    page.screenshot(path="/tmp/fx_elite.png")
    ctx.close()

    # ---- Animaciones reducidas ----
    ctx = b.new_context(viewport={"width": 1100, "height": 800})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.goto(URL)
    set_motion(page, "reduced")
    page.get_by_placeholder("Nombre del nuevo universo").fill("Reducido")
    page.get_by_role("button", name="Crear universo").click()
    page.wait_for_selector(".celebrate")
    assert page.locator(".celebrate-rays").count() == 0 and page.locator("canvas.confetti").count() == 0
    page.wait_for_function("document.querySelectorAll('.celebrate').length === 0", timeout=4000)
    ctx.close()

    # ---- Sin animaciones ----
    ctx = b.new_context(viewport={"width": 1100, "height": 800})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.goto(URL)
    set_motion(page, "off")
    page.get_by_placeholder("Nombre del nuevo universo").fill("Quieto")
    page.get_by_role("button", name="Crear universo").click()
    page.wait_for_selector(".toast-ok")
    assert page.locator(".celebrate").count() == 0, "sin animaciones no hay overlay"
    assert page.evaluate("getComputedStyle(document.querySelector('.btn-primary')).transitionDuration") in ("0s", "0s, 0s")
    ctx.close()

    # ---- Preferencia del sistema (reduced-motion) en modo automático ----
    ctx = b.new_context(reduced_motion="reduce")
    page = ctx.new_page()
    page.goto(URL)
    assert page.evaluate("document.documentElement.dataset.motion") == "reduced"
    ctx.close()
    b.close()

print("ERRORES:", errors if errors else "ninguno")
sys.exit(1 if errors else 0)
