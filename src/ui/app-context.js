// Contexto compartido de la aplicación (se completa en app.js).
const flashed = new Set();

export const app = {
  backend: null,
  library: null,
  session: null,
  refresh: () => {},
  go: (hash) => {
    location.hash = hash;
  },
  // Marca elementos recién creados para que la próxima pantalla los anime al aparecer.
  flash(ids) {
    for (const id of ids) flashed.add(id);
  },
  consumeFlash(id) {
    return flashed.delete(id);
  },
};
