/* A browser-local shelf. Keep the index separate so showing names on the
   homepage never requires reading (or decoding) trained weight deltas. */
(function () {
  'use strict';

  const INDEX = 'styles', FILES = 'files';
  let pending;
  function database() {
    if (!pending) {
      pending = new Promise((resolve, reject) => {
        const request = indexedDB.open('writn.library', 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore(INDEX, { keyPath: 'id' });
          db.createObjectStore(FILES);
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); pending = null; };
          db.onclose = () => { pending = null; };
          resolve(db);
        };
      }).catch(error => { pending = null; throw error; });
    }
    return pending;
  }

  async function access(store, run) {
    const db = await database();
    return new Promise((resolve, reject) => {
      // Every write changes both stores in one transaction. Quota errors
      // must roll back the index entry as well as the actual file.
      const tx = db.transaction(store || [INDEX, FILES], store ? 'readonly' : 'readwrite');
      tx.onabort = () => reject(tx.error || new Error('Storage unavailable.'));
      const request = run(name => tx.objectStore(name));
      tx.oncomplete = () => resolve(request.result);
    });
  }

  function uuid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = bytes[6] & 15 | 64;
    bytes[8] = bytes[8] & 63 | 128;
    return Array.from(bytes, (n, i) =>
      ([4, 6, 8, 10].includes(i) ? '-' : '') + n.toString(16).padStart(2, '0')).join('');
  }

  window.WritnLibrary = {
    async list() {
      const rows = await access(INDEX, get => get(INDEX).getAll());
      return rows.sort((a, b) => b.saved - a.saved);
    },
    read: id => access(FILES, get => get(FILES).get(id)),
    save: (name, text, id = uuid()) => access(null, get => {
      get(FILES).put(text, id);
      return get(INDEX).put({ id, name, saved: Date.now() });
    }),
    remove: id => access(null, get => {
      get(FILES).delete(id);
      return get(INDEX).delete(id);
    })
  };
})();
