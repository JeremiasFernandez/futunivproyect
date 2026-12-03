# Un universo guardado por la versión anterior (base v1, esquema 2) debe abrirse y actualizarse solo.
import sys, re
from playwright.sync_api import sync_playwright

URL = "file:///home/claude/tuligaza/index.html"
errors = []
OLD = """
async () => {
  await new Promise((res, rej) => {
    const r = indexedDB.open('tuligaza-u-u_old', 1);
    r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('meta', { keyPath: 'key' });
      for (const s of ['teams', 'persons', 'stints', 'transfers', 'assets']) d.createObjectStore(s, { keyPath: 'id' }); };
    r.onsuccess = () => { const db = r.result; const tx = db.transaction(['meta', 'teams', 'persons', 'stints'], 'readwrite');
      tx.objectStore('meta').put({ key: 'universe', id: 'u_old', name: 'Universo viejo', seed: 'AAAA-BBBB-CCCC', schemaVersion: 2, seq: 5, createdAt: 1, config: {} });
      tx.objectStore('teams').put({ id: 't1', name: 'Viejo FC', imageId: null, elo: 512, archived: false, createdSeq: 1 });
      tx.objectStore('persons').put({ id: 'p1', name: 'Arquero Viejo', role: 'arquero', roleLabel: null, elo: 500, description: '', imageId: null, archived: false, createdSeq: 2 });
      tx.objectStore('persons').put({ id: 'p2', name: 'Delantero Viejo', role: 'delantero', roleLabel: null, elo: 530, description: '', imageId: null, archived: false, createdSeq: 3 });
      for (const [i, p] of ['p1', 'p2'].entries()) tx.objectStore('stints').put({ id: 's' + i, personId: p, teamId: 't1', role: i ? 'delantero' : 'arquero', roleLabel: null, fromSeq: 4 + i, toSeq: null, reason: 'created', endReason: null });
      tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
    r.onerror = () => rej(r.error);
  });
  await new Promise((res, rej) => {
    const r = indexedDB.open('tuligaza-library', 1);
    r.onsuccess = () => { const db = r.result; const tx = db.transaction('universes', 'readwrite');
      tx.objectStore('universes').put({ id: 'u_old', name: 'Universo viejo', createdAt: 1, updatedAt: 99999999999999, summary: { teams: 1, players: 2, members: 2 } });
      tx.oncomplete = () => { db.close(); res(); }; tx.onerror = () => rej(tx.error); };
  });
}
"""
with sync_playwright() as p:
    b = p.chromium.launch()
    page = b.new_context().new_page()
    page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "ERR_" not in m.text and "fonts" not in m.text.lower() and errors.append(f"console: {m.text}"))
    page.goto(URL)
    page.evaluate("localStorage.setItem('tuligaza-settings-v1', JSON.stringify({sound:true,volume:60,hover:false,motion:'off'}))")
    page.evaluate(OLD)
    page.reload()
    page.wait_for_selector(".universe-card")
    assert "1 equipo" in page.locator(".universe-card").inner_text()
    page.get_by_role("link", name="Entrar").click()
    page.wait_for_selector(".team-card")
    assert "viejo fc" in page.locator(".team-card").inner_text().lower()
    # lo anterior sigue intacto y ahora se pueden crear competiciones
    page.locator(".team-card").click()
    page.get_by_role("tab", name="Miembros").click()
    page.wait_for_function("document.querySelectorAll('.member-card').length === 2")
    page.get_by_role("link", name="Competiciones").click()
    page.get_by_role("button", name="Nueva liga").first.click()
    page.locator(".modal input[type=text]").fill("Liga nueva")
    page.locator(".modal button[type=submit]").click()
    page.wait_for_url(re.compile(r"/comp/"))
    info = page.evaluate("""() => new Promise((res) => { const r = indexedDB.open('tuligaza-u-u_old'); r.onsuccess = () => {
      const db = r.result; res({ version: db.version, stores: [...db.objectStoreNames].sort() }); db.close(); }; })""")
    print("base:", info)
    assert info["version"] == 2 and all(s in info["stores"] for s in ["competitions", "seasons", "ties", "matches"])
    page.reload()
    page.wait_for_selector(".banner-title")
    assert "liga nueva" in page.locator(".banner-title").text_content().lower()
    b.close()
print("ERRORES:", errors if errors else "ninguno")
sys.exit(1 if errors else 0)
