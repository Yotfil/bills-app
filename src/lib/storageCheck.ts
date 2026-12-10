// Pedido de revisar ya el almacenamiento local, sin esperar la revisión periódica.
//
// Lo usa la descarga del registro: en el iPhone, al cerrarse la ventana de "guardar archivo" el
// almacenamiento puede quedar colgado, y la app nunca dejó de estar "visible", así que no hay otro
// evento que lo avise. Lo escucha `useStorageHangWatch`. Si nadie escucha, no pasa nada.
export const STORAGE_CHECK_EVENT = 'mis-luks:storage-check';

/** Pide al vigilante que revise de cerca durante el próximo minuto. Nunca lanza. */
export function requestStorageCheck(): void {
  try {
    window.dispatchEvent(new Event(STORAGE_CHECK_EVENT));
  } catch {
    // Sin `window` (tests de dominio) no hay vigilante al que avisar.
  }
}
