// Sonda de la caché local de Firestore: comprueba que Firestore puede leer lo que tiene guardado en
// el dispositivo.
//
// Por qué existe además de `indexedDbProbe`: en el iPhone (0.15.2) la sonda directa de IndexedDB, que
// usa una base aparte, no vio el cuelgue. Esta pasa por el mismo camino que usa la app para mostrar
// datos (la cola interna de Firestore y su propia base), así que mide el síntoma real: si Firestore no
// puede leer su caché, las pantallas se quedan sin datos. No usa la red.
import { doc, getDocFromCache } from 'firebase/firestore';
import { db } from './firebase';
import type { StorageHealth } from '../domain/storageHang';
import type { FirestoreCacheProbeOptions } from './FirestoreCacheProbeOptions';

export type { FirestoreCacheProbeOptions } from './FirestoreCacheProbeOptions';

const DEFAULT_TIMEOUT_MS = 3000;
const DEFAULT_ATTEMPTS = 2;

function probeOnce(read: () => Promise<unknown>, timeoutMs: number): Promise<StorageHealth> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('hung'), timeoutMs);
    const finish = (health: StorageHealth) => {
      clearTimeout(timer);
      resolve(health);
    };
    try {
      read().then(
        () => finish('ok'),
        () => finish('unavailable'),
      );
    } catch {
      finish('unavailable');
    }
  });
}

/**
 * Dice si Firestore puede leer de su caché local el documento del usuario (`users/{uid}`, que la app
 * mantiene siempre en caché mientras hay sesión). 'hung' = ningún intento respondió a tiempo;
 * 'unavailable' = respondió con error (p.ej. el documento aún no está en caché). Nunca lanza.
 */
export async function checkFirestoreCache(
  uid: string,
  options: FirestoreCacheProbeOptions = {},
): Promise<StorageHealth> {
  const firestore = db;
  const read =
    options.read ?? (firestore ? () => getDocFromCache(doc(firestore, 'users', uid)) : null);
  if (!read) return 'unavailable';
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const attempts = options.attempts ?? DEFAULT_ATTEMPTS;
  let health: StorageHealth = 'hung';
  for (let i = 0; i < attempts && health === 'hung'; i += 1) {
    health = await probeOnce(read, timeoutMs);
  }
  return health;
}
