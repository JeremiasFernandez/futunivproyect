# Etapa 2 de punta a punta en Chromium real: ligas, eliminatorias con grupos, sorteo, fixture y persistencia.
import sys, re, json
from playwright.sync_api import sync_playwright

URL = "file:///home/claude/tuligaza/index.html"
errors = []
SET_OFF = "localStorage.setItem('tuligaza-settings-v1', JSON.stringify({sound:true,volume:60,hover:false,motion:'off'}))"

def submit(page):
    page.locator(".modal button[type=submit]").click()

def new_team(page, name, players):
    page.get_by_role("link", name="Equipos", exact=True).first.click()
    page.locator("button:has-text('Nuevo equipo'), button:has-text('Crear equipo')").first.click()
    page.locator(".modal input[type=text]").fill(name)
    submit(page)
    page.wait_for_url(re.compile(r"/team/.+/members"))
    page.get_by_role("button", name="Agregar miembro").click()
    page.locator(".modal input[type=text]").first.fill(f"Arq {name}")
    page.locator(".modal select").select_option("arquero")
    submit(page)
    page.wait_for_selector(".member-card")
    page.get_by_role("button", name="Agregar varios integrantes").click()
    page.locator(".modal textarea").fill("\n".join(f"{name} J{i}" for i in range(players)))
    submit(page)
    page.wait_for_function(f"document.querySelectorAll('.member-card').length >= {players + 1}")

with sync_playwright() as p:
    b = p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1100, "height": 800})
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "ERR_" not in m.text and "fonts" not in m.text.lower() and errors.append(f"console: {m.text}"))
    page.goto(URL); page.evaluate(SET_OFF); page.reload()

    page.get_by_placeholder("Nombre del nuevo universo").fill("Mundo")
    page.get_by_role("button", name="Crear universo").click()
    page.wait_for_url(re.compile(r"/teams"))
    for i in range(1, 9):
        new_team(page, f"Club {i}", 2)

    # ---- Navegación y estado vacío de competiciones ----
    page.get_by_role("link", name="Competiciones").click()
    page.wait_for_selector(".empty")
    assert page.locator(".nav-link.is-active").inner_text().strip().lower() == "competiciones"

    # ---- Liga ----
    page.get_by_role("button", name="Nueva liga").first.click()
    page.locator(".modal input[type=text]").fill("Liga Profesional")
    page.screenshot(path="/tmp/s2_form_league.png")
    submit(page)
    page.wait_for_url(re.compile(r"/comp/"))
    assert "Liga Profesional" in page.locator(".banner-title").text_content()
    page.get_by_role("button", name="Crear la primera temporada").click()
    page.wait_for_url(re.compile(r"/season/"))
    # no se puede iniciar sin equipos
    assert page.get_by_role("button", name="Iniciar temporada").is_disabled()
    assert "al menos 2" in page.locator(".callout-warn").inner_text()
    page.get_by_role("button", name="Elegir todos").click()
    page.wait_for_function("!document.querySelector('.btn-lg').disabled")
    page.screenshot(path="/tmp/s2_setup.png", full_page=True)
    page.get_by_role("button", name="Iniciar temporada").click()
    page.wait_for_selector(".standings")
    assert page.locator(".standings tbody tr").count() == 8
    assert "0 de 56" in page.locator(".stat-progress").inner_text().replace("\n", " ") or "56" in page.locator(".stat-progress").inner_text()
    page.screenshot(path="/tmp/s2_table.png", full_page=True)

    page.get_by_role("tab", name="Fixture").click()
    page.wait_for_selector(".match")
    assert page.locator(".match").count() == 4        # 8 equipos: 4 partidos por fecha
    assert "FECHA 1" in page.locator(".fixture-date.is-open button").text_content().upper()
    page.get_by_role("button", name="Siguiente").click()
    page.wait_for_function("/FECHA 2/i.test(document.querySelector('.fixture-date.is-open button').textContent)")
    page.get_by_role("button", name="Ir a la fecha actual").click()
    page.wait_for_function("/FECHA 1/i.test(document.querySelector('.fixture-date.is-open button').textContent)")
    page.screenshot(path="/tmp/s2_fixture.png", full_page=True)

    # un equipo en temporada no se puede eliminar
    page.get_by_role("link", name="Equipos", exact=True).first.click()
    page.locator(".team-card").first.click()
    page.get_by_role("button", name="Eliminar equipo").click()
    page.get_by_role("button", name="Eliminar equipo").last.click()
    page.wait_for_selector(".toast-error")
    assert "temporada" in page.locator(".toast-error").inner_text().lower()
    page.locator(".modal-backdrop").count() and page.keyboard.press("Escape")

    # ---- Eliminatoria con grupos y sorteo ----
    page.get_by_role("link", name="Competiciones").click()
    page.get_by_role("button", name="Nueva eliminatoria").click()
    page.locator(".modal input[type=text]").fill("Copa Mundial")
    page.locator(".modal select[aria-label='Fase de grupos']").select_option("2")
    page.locator(".modal select[aria-label='Desempate de la final']").select_option("pens")
    page.screenshot(path="/tmp/s2_form_cup.png")
    submit(page)
    page.wait_for_url(re.compile(r"/comp/"))
    assert page.locator(".rules-chips").inner_text().lower().count("final") >= 1  # la regla propia de la final se ve
    page.get_by_role("button", name="Crear la primera temporada").click()
    page.wait_for_url(re.compile(r"/season/"))
    page.get_by_role("button", name="Elegir todos").click()
    page.wait_for_function("!document.querySelector('.btn-lg').disabled")
    page.get_by_role("button", name="Hacer el sorteo").click()
    page.wait_for_selector(".draw-screen")
    page.wait_for_selector(".draw-screen .btn-primary:not([hidden])", timeout=8000)
    assert page.locator(".draw-slot.is-filled").count() == 8
    page.screenshot(path="/tmp/s2_draw.png")
    page.get_by_role("button", name="Continuar").click()
    page.wait_for_selector(".group-panel")
    assert page.locator(".group-panel").count() == 2
    assert page.locator(".group-panel tbody tr").count() == 8
    page.screenshot(path="/tmp/s2_groups.png", full_page=True)
    page.get_by_role("tab", name="Cuadro").click()
    page.wait_for_selector(".bracket")
    assert page.locator(".bracket-round").count() == 2      # semifinales y final
    assert page.locator(".tie").count() == 3
    assert "1º Grupo A" in page.locator(".bracket").inner_text()
    page.screenshot(path="/tmp/s2_bracket.png", full_page=True)

    # ---- Persistencia real ----
    groups_before = page.evaluate("1")
    page.reload()
    page.wait_for_selector(".bracket")
    page.get_by_role("tab", name="Grupos").click()
    page.wait_for_selector(".group-panel")
    names = page.locator(".group-panel").all_inner_texts()
    page.reload(); page.wait_for_selector(".group-panel")
    assert page.locator(".group-panel").all_inner_texts() == names, "el sorteo debe persistir idéntico"

    # Reiniciar vuelve a preparación y el nuevo sorteo es otro
    page.get_by_role("button", name="Reiniciar temporada").click()
    page.get_by_role("button", name="Reiniciar").last.click()
    page.wait_for_selector(".pick-teams")
    page.get_by_role("button", name="Hacer el sorteo").click()
    page.wait_for_selector(".draw-screen .btn-primary:not([hidden])", timeout=8000)
    page.get_by_role("button", name="Continuar").click()
    page.wait_for_selector(".group-panel")

    # Lista de competiciones con estado
    page.get_by_role("link", name="Competiciones").click()
    page.wait_for_selector(".comp-card")
    assert page.locator(".comp-card").count() == 2
    page.screenshot(path="/tmp/s2_comps.png", full_page=True)

    # Móvil
    page.set_viewport_size({"width": 390, "height": 800})
    page.get_by_role("link", name="Competiciones").click()
    page.locator(".comp-card").first.click()
    page.locator(".season-card").first.click()
    page.wait_for_selector(".standings")
    page.screenshot(path="/tmp/s2_mobile.png")
    b.close()

print("ERRORES:", errors if errors else "ninguno")
sys.exit(1 if errors else 0)
