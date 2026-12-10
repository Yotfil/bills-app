// Qué hacer cuando el almacenamiento local del dispositivo (IndexedDB) deja de responder.
//
// En el iPhone (WebKit) IndexedDB a veces se cuelga sin dar error. Firestore guarda ahí antes de
// entregar datos, así que la app queda sin datos y lo anotado no sube. Recargar la página lo destraba
// (comprobado en el iPhone del dueño, 2026-12-10), y por eso la app se recarga sola al detectarlo.

/** Resultado de una sonda: 'ok' responde; 'hung' no respondió a tiempo; 'unavailable' falló con error. */
export type StorageHealth = 'ok' | 'hung' | 'unavailable';

/**
 * Dice si una sonda encontró el almacenamiento roto. No responder ('hung') siempre lo es. Un error
 * ('unavailable') solo si ANTES había funcionado en esta misma carga de la página: WebKit, al perder
 * IndexedDB, puede contestar con error a las peticiones nuevas en vez de dejarlas colgadas. Si nunca
 * funcionó (modo privado, sin espacio), recargar no arregla nada y no se toma por roto.
 */
export function isStorageBroken(health: StorageHealth, wasOkBefore: boolean): boolean {
  return health === 'hung' || (health === 'unavailable' && wasOkBefore);
}

/** Tiempo mínimo entre dos recargas automáticas: evita un bucle si recargar no lo arregla. */
export const HANG_RELOAD_COOLDOWN_MS = 60_000;

/** 'reload' = recargar la app sola; 'notice' = ya se recargó hace poco y sigue igual: avisar. */
export type HangAction = 'reload' | 'notice';

/**
 * Decide qué hacer ante un cuelgue. `lastReloadAt` es cuándo se recargó por esto la última vez
 * (null si nunca en esta sesión). Una fecha en el futuro (reloj cambiado) no bloquea la recarga.
 */
export function hangAction(lastReloadAt: number | null, now: number): HangAction {
  if (lastReloadAt === null || lastReloadAt > now) return 'reload';
  return now - lastReloadAt < HANG_RELOAD_COOLDOWN_MS ? 'notice' : 'reload';
}
