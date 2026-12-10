// Opciones de la sonda de la caché de Firestore (`checkFirestoreCache`). Todas tienen valor por
// defecto; existen para poder probarla sin Firestore ni tiempos reales.
export interface FirestoreCacheProbeOptions {
  /** Cuánto esperar cada intento antes de darlo por colgado. */
  timeoutMs?: number;
  /** Cuántos intentos seguidos sin respuesta hacen falta para decir que está colgado. */
  attempts?: number;
  /** Lectura a usar (por defecto, el documento del usuario desde la caché local de Firestore). */
  read?: () => Promise<unknown>;
}
