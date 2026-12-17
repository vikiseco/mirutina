// Almacenamiento local en IndexedDB. Todo se carga en memoria al abrir.
const DB_NAME = 'mi-rutina';
const DB_VERSION = 1;
let dbp;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('routines')) db.createObjectStore('routines', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function all(store) {
  return new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadAll() {
  const db = await open();
  const tx = db.transaction(['routines', 'sessions', 'kv'], 'readonly');
  const routines = await all(tx.objectStore('routines'));
  const sessions = await all(tx.objectStore('sessions'));
  const week = await new Promise((res, rej) => {
    const r = tx.objectStore('kv').get('week');
    r.onsuccess = () => res(r.result || null);
    r.onerror = () => rej(r.error);
  });
  return { routines, sessions, week };
}

export async function put(storeName, value) {
  const db = await open();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).put(value);
  return done(tx);
}

export async function del(storeName, id) {
  const db = await open();
  const tx = db.transaction(storeName, 'readwrite');
  tx.objectStore(storeName).delete(id);
  return done(tx);
}

export async function putWeek(week) {
  const db = await open();
  const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(week, 'week');
  return done(tx);
}

// Reemplaza todos los datos (para importar un respaldo).
export async function replaceAll({ routines, sessions, week }) {
  const db = await open();
  const tx = db.transaction(['routines', 'sessions', 'kv'], 'readwrite');
  const r = tx.objectStore('routines'), s = tx.objectStore('sessions'), kv = tx.objectStore('kv');
  r.clear(); s.clear(); kv.clear();
  routines.forEach(x => r.put(x));
  sessions.forEach(x => s.put(x));
  kv.put(week, 'week');
  return done(tx);
}
