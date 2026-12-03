const memory = new Map();
const prefixOf = (universeId) => `tuligaza-fixture:${universeId}:`;
const keyOf = (universeId, seasonId) => prefixOf(universeId) + seasonId;

export function pinnedFixtureDate(universeId, seasonId) {
  const key = keyOf(universeId, seasonId);
  if (memory.has(key)) return memory.get(key);
  try {
    return Number(sessionStorage.getItem(key)) || null;
  } catch {
    return null;
  }
}

export function pinFixtureDate(universeId, seasonId, date) {
  const key = keyOf(universeId, seasonId);
  memory.set(key, date);
  try {
    sessionStorage.setItem(key, String(date));
  } catch {
    // El navegador puede deshabilitar el almacenamiento de sesión.
  }
}

export function clearFixtureDates(universeId) {
  const prefix = prefixOf(universeId);
  for (const key of memory.keys()) if (key.startsWith(prefix)) memory.delete(key);
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch {
    // El navegador puede deshabilitar el almacenamiento de sesión.
  }
}
