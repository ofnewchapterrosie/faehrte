// Dünner IndexedDB-Wrapper. Alle Daten bleiben auf dem Gerät.
const NAME = 'faehrte';
const VERSION = 1;
export const STORES = {
  profile: { keyPath: 'id' },
  connections: { keyPath: 'id' },
  activities: { keyPath: 'id', indexes: ['date'] },
  wellness: { keyPath: 'date' },
  checkins: { keyPath: 'date' },
  readiness: { keyPath: 'date' },
  plan: { keyPath: 'id' },
  workouts: { keyPath: 'id', indexes: ['date'] },
  fitness: { keyPath: 'id', indexes: ['date'] },
  engineLog: { keyPath: 'seq', autoIncrement: true },
  settings: { keyPath: 'key' },
};

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, def] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(name)) continue;
        const os = db.createObjectStore(name, { keyPath: def.keyPath, autoIncrement: !!def.autoIncrement });
        for (const ix of def.indexes || []) os.createIndex(ix, ix);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const os = t.objectStore(store);
    let result;
    Promise.resolve(fn(os)).then((r) => { result = r; });
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const wrap = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export const db = {
  get: (store, key) => tx(store, 'readonly', (os) => wrap(os.get(key))),
  all: (store) => tx(store, 'readonly', (os) => wrap(os.getAll())),
  put: (store, val) => tx(store, 'readwrite', (os) => wrap(os.put(val))),
  putMany: (store, vals) => tx(store, 'readwrite', (os) => Promise.all(vals.map((v) => wrap(os.put(v))))),
  del: (store, key) => tx(store, 'readwrite', (os) => wrap(os.delete(key))),
  delMany: (store, keys) => tx(store, 'readwrite', (os) => Promise.all(keys.map((k) => wrap(os.delete(k))))),
  clear: (store) => tx(store, 'readwrite', (os) => wrap(os.clear())),
  range: (store, index, from, to) => tx(store, 'readonly', (os) => wrap((index ? os.index(index) : os).getAll(IDBKeyRange.bound(from, to)))),
  async setting(key, fallback = null) { const r = await db.get('settings', key); return r ? r.value : fallback; },
  setSetting: (key, value) => db.put('settings', { key, value }),
  async log(rule, text, data = {}) { return db.put('engineLog', { at: new Date().toISOString(), rule, text, data, engineVersion: ENGINE_VERSION }); },
};

export const ENGINE_VERSION = '1.0.0';

// Backup: alles außer Zugangsdaten optional verschlüsselt exportieren
export async function exportAll({ includeSecrets = true } = {}) {
  const out = { app: 'faehrte', schema: VERSION, engineVersion: ENGINE_VERSION, exportedAt: new Date().toISOString(), data: {} };
  for (const s of Object.keys(STORES)) {
    let rows = await db.all(s);
    if (s === 'connections' && !includeSecrets) rows = rows.map((r) => ({ id: r.id }));
    out.data[s] = rows;
  }
  return out;
}

export async function importAll(dump) {
  if (dump.app !== 'faehrte') throw new Error('Keine FÄHRTE-Sicherung');
  for (const s of Object.keys(STORES)) {
    if (!dump.data[s]) continue;
    await db.clear(s);
    await db.putMany(s, dump.data[s]);
  }
}

async function deriveKey(password, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function encryptJson(obj, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
  return { app: 'faehrte', encrypted: true, salt: b64(salt), iv: b64(iv), data: b64(ct) };
}

export async function decryptJson(env, password) {
  const key = await deriveKey(password, unb64(env.salt));
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(env.iv) }, key, unb64(env.data));
  return JSON.parse(new TextDecoder().decode(pt));
}

export async function requestPersistence() {
  try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; }
}
