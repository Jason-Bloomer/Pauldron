// Small wrappers that never throw: storage can be missing in sandboxes or private windows.
export const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('pauldron.' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
  },
  set(key, value) { try { localStorage.setItem('pauldron.' + key, JSON.stringify(value)); } catch { /* ignore */ } },
};

function openDB() {
  return new Promise((res, rej) => {
    try {
      const r = indexedDB.open('pauldron', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    } catch (e) { rej(e); }
  });
}
export const idb = {
  async get(key) {
    const db = await openDB();
    return new Promise((res, rej) => { const t = db.transaction('kv').objectStore('kv').get(key); t.onsuccess = () => res(t.result); t.onerror = () => rej(t.error); });
  },
  async set(key, val) {
    const db = await openDB();
    return new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(val, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
  },
  async del(key) {
    const db = await openDB();
    return new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').delete(key); t.oncomplete = () => res(); });
  },
};
