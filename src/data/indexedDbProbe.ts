// Sonda de IndexedDB: comprueba que el almacenamiento local del dispositivo responde.
//
// Por qué existe: en el iPhone (WebKit) IndexedDB a veces deja de responder SIN dar error. Firestore
// guarda ahí antes de entregar datos (persistencia offline, CLAUDE.md §3), así que con IndexedDB colgado
// la red sigue viva pero la app no recibe nada ni sube lo anotado. La sonda usa una base propia y
// diminuta: no toca la de Firestore.
import type { StorageHealth } from '../domain/storageHang';
import type { IndexedDbProbeOptions } from './IndexedDbProbeOptions';

export type { IndexedDbProbeOptions } from './IndexedDbProbeOptions';

/** 'ok' responde; 'hung' no respondió a tiempo; 'unavailable' no existe o falló con error. */
export type IndexedDbHealth = StorageHealth;

const PROBE_DB = 'mis-luks-sonda';
const PROBE_STORE = 'sonda';
// Un IndexedDB sano responde en milisegundos. El tope es amplio y se confirma con un segundo intento
// para no tomar por cuelgue un dispositivo lento al volver de segundo plano.
const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_ATTEMPTS = 2;

/** Abre la base de la sonda y escribe un valor. Si IndexedDB está colgado, nunca termina. */
function writeProbe(factory: IDBFactory): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.open(PROBE_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(PROBE_STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      // Aunque la sonda ya se haya rendido por tiempo, la conexión se cierra cuando por fin abre.
      const database = request.result;
      try {
        const tx = database.transaction(PROBE_STORE, 'readwrite');
        tx.objectStore(PROBE_STORE).put(Date.now(), 'last');
        tx.oncomplete = () => {
          database.close();
          resolve();
        };
        tx.onabort = () => {
          database.close();
          reject(tx.error);
        };
      } catch (error) {
        database.close();
        reject(error);
      }
    };
  });
}

/** Un intento: escribe en la base de la sonda y lista las bases, con tope de tiempo. */
function probeOnce(factory: IDBFactory, timeoutMs: number): Promise<IndexedDbHealth> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('hung'), timeoutMs);
    const finish = (health: IndexedDbHealth) => {
      clearTimeout(timer);
      resolve(health);
    };
    try {
      // `databases()` es la llamada que se vio colgada en el iPhone del dueño; no todos los
      // navegadores la tienen.
      const listed = typeof factory.databases === 'function' ? factory.databases() : null;
      Promise.all([writeProbe(factory), listed]).then(
        () => finish('ok'),
        () => finish('unavailable'),
      );
    } catch {
      finish('unavailable');
    }
  });
}

/**
 * Dice si IndexedDB responde. Solo devuelve 'hung' si NINGÚN intento respondió a tiempo. Nunca lanza.
 * Un error es 'unavailable'; quien llama decide si cuenta como roto (`isStorageBroken`).
 */
export async function checkIndexedDb(
  options: IndexedDbProbeOptions = {},
): Promise<IndexedDbHealth> {
  const factory =
    options.factory ?? (typeof indexedDB === 'undefined' ? undefined : indexedDB) ?? null;
  if (!factory) return 'unavailable';
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  let health: IndexedDbHealth = 'hung';
  for (let i = 0; i < attempts && health === 'hung'; i += 1) {
    health = await probeOnce(factory, timeoutMs);
  }
  return health;
}
