// Opciones de la sonda de IndexedDB (`checkIndexedDb`). Todas tienen valor por defecto; existen para
// poder probarla sin esperar los tiempos reales.
export interface IndexedDbProbeOptions {
  /** Cuánto esperar cada intento antes de darlo por colgado. */
  timeoutMs?: number;
  /** Cuántos intentos seguidos sin respuesta hacen falta para decir que está colgado. */
  attempts?: number;
  /** IndexedDB a usar (por defecto, el del navegador). */
  factory?: IDBFactory;
}
