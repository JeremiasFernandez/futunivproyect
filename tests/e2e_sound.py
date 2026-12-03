# Verifica que los sonidos realmente se generan y que se pueden apagar y regular.
import sys, re
from playwright.sync_api import sync_playwright

URL = "file:///home/claude/tuligaza/index.html"
HOOK = """
window.__osc = 0; window.__gain = [];
const Orig = window.AudioContext;
window.AudioContext = class extends Orig {
  createOscillator() { window.__osc++; return super.createOscillator(); }
  createGain() { const g = super.createGain(); window.__gain.push(g); return g; }
};
"""
errors = []
with sync_playwright() as p:
    b = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    ctx = b.new_context()
    ctx.add_init_script(HOOK)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(URL)
    page.evaluate("localStorage.removeItem('tuligaza-settings-v1')")
    page.reload()

    page.get_by_placeholder("Nombre del nuevo universo").fill("Sonido")
    page.get_by_role("button", name="Crear universo").click()   # clic + sonido de nueva partida
    page.wait_for_selector(".empty")
    with_sound = page.evaluate("window.__osc")
    print("osciladores con sonido activo:", with_sound)
    assert with_sound >= 5, "debe sonar clic + fanfarria de nueva partida"

    # Apagar el sonido desde Configuración
    page.get_by_role("button", name="Configuración").click()
    page.locator(".modal input[type=checkbox]").first.uncheck()
    page.wait_for_timeout(200)
    before = page.evaluate("window.__osc")
    page.get_by_role("button", name="Listo").click()
    page.locator(".nav-transfers > summary").click()
    page.locator(".nav-transfers-options").get_by_role("link", name="Transferencias").click()
    page.get_by_role("link", name="Equipos", exact=True).first.click()
    page.wait_for_timeout(300)
    after = page.evaluate("window.__osc")
    print("osciladores nuevos con sonido apagado:", after - before)
    assert after == before, "con el sonido apagado no debe generarse audio"

    # Volumen: se refleja en la ganancia maestra
    page.get_by_role("button", name="Configuración").click()
    page.locator(".modal input[type=checkbox]").first.check()
    page.locator(".modal input[type=range]").fill("20")
    page.locator(".modal input[type=range]").dispatch_event("change")
    page.wait_for_timeout(200)
    master_low = page.evaluate("window.__gain[0].gain.value")
    page.locator(".modal input[type=range]").fill("100")
    page.wait_for_timeout(100)
    master_high = page.evaluate("window.__gain[0].gain.value")
    print("ganancia maestra 20%% -> 100%%: %.3f -> %.3f" % (master_low, master_high))
    assert master_high > master_low * 3
    b.close()
print("ERRORES:", errors or "ninguno")
sys.exit(1 if errors else 0)
