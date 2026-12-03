# Prueba de punta a punta en Chromium real sobre dist/index.html (IndexedDB verdadero).
import sys, re, json
from playwright.sync_api import sync_playwright

URL = "file:///home/claude/tuligaza/index.html"
errors = []
SETTINGS_OFF = "localStorage.setItem('tuligaza-settings-v1', JSON.stringify({sound:true,volume:60,hover:false,motion:'off'}))"

def modal_submit(page):
    page.locator(".modal button[type=submit]").click()

def watch(page):
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "fonts" not in m.text.lower() and "ERR_" not in m.text and errors.append(f"console: {m.text}"))

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1100, "height": 800})
    page = ctx.new_page()
    watch(page)
    page.goto(URL)
    page.evaluate(SETTINGS_OFF)  # animaciones apagadas para que la prueba no espere efectos
    page.reload()

    # Pantalla de título
    assert page.locator(".logo-text").first.inner_text().replace("\n", "") == "TULIGAZA"
    page.get_by_placeholder("Nombre del nuevo universo").fill("Liga de prueba")
    page.get_by_role("button", name="Crear universo").click()
    page.wait_for_url(re.compile(r"#/u/.+/teams"))
    assert page.locator(".empty").count() == 1, "debería mostrar estado vacío de equipos"

    # Equipo A: el formulario NO tiene campo de ELO
    page.get_by_role("button", name="Crear equipo").click()
    assert page.locator(".modal input[type=number]").count() == 0, "el ELO no debe ser editable"
    assert "500" in page.locator(".modal .note").inner_text()
    page.locator(".modal input[type=text]").fill("Racing Club")
    modal_submit(page)
    page.wait_for_url(re.compile(r"/team/.+/members"))
    assert "Racing Club" in page.locator(".banner-title").text_content()
    assert page.locator(".badge-draft").count() == 1, "equipo nuevo debe estar en borrador"
    assert "500" in page.locator(".banner .elo-num").inner_text()
    assert page.locator(".banner .tier-none").count() == 1, "sin diferencias de ELO no hay tier"

    # Jugadores en bloque
    page.get_by_role("button", name="Agregar varios integrantes").click()
    assert page.locator(".modal input[type=number]").count() == 0
    page.locator(".modal textarea").fill("Juan Pérez\nMartín López\nLucas Díaz")
    modal_submit(page)
    page.wait_for_selector(".member-card")
    assert page.locator(".member-card").count() == 3
    assert page.locator(".member-card .pcard-elo b").first.inner_text() == "500"

    # Arquero + DT
    page.get_by_role("button", name="Agregar miembro").click()
    page.locator(".modal input[type=text]").first.fill("Gabi Arquero")
    page.locator(".modal select").select_option("arquero")
    modal_submit(page)
    page.wait_for_selector(".group-title:has-text('Arqueros')")
    assert page.locator(".badge-draft").count() == 0, "con arquero + jugadores ya no es borrador"

    page.get_by_role("button", name="Agregar miembro").click()
    page.locator(".modal input[type=text]").first.fill("Don Bielsa")
    page.locator(".modal select").select_option("dt")
    assert page.locator(".modal .note").is_hidden(), "el DT no tiene ELO"
    modal_submit(page)
    page.wait_for_selector(".group-title:has-text('Director técnico')")

    # Segundo DT -> pide confirmación de reemplazo
    page.get_by_role("button", name="Agregar miembro").click()
    page.locator(".modal input[type=text]").first.fill("Otro DT")
    page.locator(".modal select").select_option("dt")
    modal_submit(page)
    page.get_by_role("button", name="Reemplazar DT").click()
    page.wait_for_selector(".member-card:has-text('Otro DT')")
    assert page.locator(".member-card:has-text('Don Bielsa')").count() == 0

    titles = [re.sub(r"\d+$", "", t).strip() for t in page.locator(".group-title").all_inner_texts()]
    print("Grupos (lista):", titles)

    # Vista cancha
    page.get_by_role("button", name="Cancha").click()
    page.wait_for_selector(".pitch .token")
    assert page.locator(".pitch .token").count() == 4
    assert page.locator(".pitch-row[data-line=arquero] .token").count() == 1
    page.screenshot(path="/tmp/shot_pitch.png", full_page=True)
    page.get_by_role("button", name="Lista").click()
    page.wait_for_selector(".member-card")

    # Equipo B
    page.get_by_role("link", name="Equipos", exact=True).first.click()
    page.get_by_role("button", name="Nuevo equipo").click()
    page.locator(".modal input[type=text]").fill("Boca")
    modal_submit(page)
    page.wait_for_url(re.compile(r"/team/.+/members"))
    page.get_by_role("button", name="Agregar miembro").click()
    page.locator(".modal input[type=text]").first.fill("Arq Boca")
    page.locator(".modal select").select_option("arquero")
    modal_submit(page)
    page.wait_for_selector(".member-card")

    # Mercado de pases: Juan Pérez -> Boca
    page.locator(".nav-transfers > summary").click()
    page.locator(".nav-transfers-options").get_by_role("link", name="Transferencias").click()
    assert page.locator(".deal button.btn-primary").is_disabled()
    page.locator(".pick-player:has-text('Juan Pérez')").click()
    page.locator(".pick-team:has-text('Boca')").click()
    page.screenshot(path="/tmp/shot_market.png", full_page=True)
    page.locator(".deal button.btn-primary").click()
    page.wait_for_selector(".toast-ok")
    page.wait_for_function("document.querySelectorAll('.list-rows li').length === 2")
    feed = page.locator(".list-rows").inner_text().lower()
    assert "transferencia" in feed and "baja" in feed  # el traspaso y la baja del DT reemplazado

    # Persistencia real: recargar
    page.reload()
    page.wait_for_selector(".list-rows li")
    page.get_by_role("link", name="Equipos", exact=True).first.click()
    page.wait_for_selector(".team-card")
    assert page.locator(".team-card").count() == 2
    assert "500" in page.locator(".team-card .elo-num").first.inner_text()
    page.screenshot(path="/tmp/shot_teams.png", full_page=True)

    # Perfil de jugador con historial y ELO
    page.locator(".nav-transfers > summary").click()
    page.locator(".nav-transfers-options").get_by_role("link", name="Transferencias").click()
    page.locator(".list-rows a:has-text('Juan Pérez')").click()
    page.wait_for_selector(".banner-person")
    assert page.locator(".panel:has-text('Clubes') li").count() == 2
    assert "500" in page.locator(".banner-person .elo-num").inner_text()
    page.screenshot(path="/tmp/shot_person.png", full_page=True)

    # Configuración: se guarda y se aplica
    page.get_by_role("button", name="Configuración").click()
    page.wait_for_selector(".modal select[aria-label=Animaciones]")
    page.locator(".modal select[aria-label=Animaciones]").select_option("reduced")
    assert page.evaluate("document.documentElement.dataset.motion") == "reduced"
    page.locator(".modal input[type=checkbox]").first.uncheck()
    assert page.locator(".modal input[type=range]").is_disabled()
    page.screenshot(path="/tmp/shot_settings.png")
    page.get_by_role("button", name="Listo").click()
    saved = json.loads(page.evaluate("localStorage.getItem('tuligaza-settings-v1')"))
    assert saved["motion"] == "reduced" and saved["sound"] is False, saved
    page.reload()
    assert page.evaluate("document.documentElement.dataset.motion") == "reduced"

    # Home: tarjeta del universo con resumen
    page.get_by_role("link", name="Cambiar de universo").click()
    page.wait_for_selector(".universe-card")
    assert "2 equipos" in page.locator(".universe-card").inner_text()
    page.screenshot(path="/tmp/shot_home.png", full_page=True)

    # Duplicar y eliminar
    page.get_by_role("button", name="Duplicar").click()
    modal_submit(page)
    page.wait_for_function("document.querySelectorAll('.universe-card').length === 2")
    page.locator(".universe-card:has-text('(copia)') button:has-text('Eliminar')").click()
    page.locator(".modal input[type=text]").fill(page.locator(".universe-delete-code").inner_text())
    page.get_by_role("button", name="Eliminar universo").click()
    page.wait_for_function("document.querySelectorAll('.universe-card').length === 1")

    # Móvil
    page.set_viewport_size({"width": 390, "height": 800})
    page.screenshot(path="/tmp/shot_home_mobile.png", full_page=False)
    page.get_by_role("link", name="Entrar").click()
    page.wait_for_selector(".team-card")
    page.screenshot(path="/tmp/shot_mobile.png", full_page=False)
    page.locator(".team-card").first.click()
    page.wait_for_selector(".banner")
    page.screenshot(path="/tmp/shot_mobile_team.png", full_page=False)
    b.close()

print("ERRORES:", errors if errors else "ninguno")
sys.exit(1 if errors else 0)
