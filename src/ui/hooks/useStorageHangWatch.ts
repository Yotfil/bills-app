import { useEffect } from 'react';
import { checkIndexedDb } from '../../data/indexedDbProbe';
import { track } from '../../data/usageTracker';
import { hangAction } from '../../domain/storageHang';
import { useToastStore } from '../../store/toastStore';

/** Cada cuánto se revisa mientras la app está a la vista. */
const CHECK_EVERY_MS = 30_000;
// Cuándo se recargó por un cuelgue (sessionStorage: sobrevive a la recarga, no al cierre de la app).
const RELOAD_MARK_KEY = 'storage-hang-reload-at';

export const STORAGE_HANG_NOTICE =
  'La app no puede leer sus datos en este dispositivo. Ciérrala del todo y vuelve a abrirla. Lo que anotes ahora podría no guardarse.';

/** Qué provocó la revisión. Va al registro de uso (solo este código, sin datos del usuario). */
type CheckTrigger = 'start' | 'visible' | 'interval';

function readReloadMark(): number | null {
  try {
    const raw = sessionStorage.getItem(RELOAD_MARK_KEY);
    const at = raw === null ? NaN : Number(raw);
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

function writeReloadMark(at: number): boolean {
  try {
    sessionStorage.setItem(RELOAD_MARK_KEY, String(at));
    return true;
  } catch {
    return false;
  }
}

const reloadPage = () => window.location.reload();

/**
 * Vigila el almacenamiento local (IndexedDB) y recarga la app si se cuelga.
 *
 * En el iPhone, IndexedDB a veces deja de responder sin dar error (al volver de segundo plano o tras
 * "Recalcular saldos" y "Descargar registro"). La app queda sin datos y lo anotado no sube, aunque
 * muestre "Guardado". Recargar la página lo destraba, así que al detectarlo se recarga sola: cuanto
 * antes, menos se alcanza a anotar en falso. Conserva el modo sin conexión (CLAUDE.md §3).
 *
 * Revisa al abrir, al volver a la app y cada 30 s mientras está a la vista. Si ya recargó hace menos
 * de un minuto y sigue colgado, no entra en bucle: deja un aviso fijo. Se monta una vez en la raíz.
 */
export function useStorageHangWatch(reload: () => void = reloadPage): void {
  useEffect(() => {
    let checking = false;
    let stopped = false;
    let noticed = false;

    const onHang = (trigger: CheckTrigger) => {
      const now = Date.now();
      // Sin poder guardar la marca no hay cómo evitar el bucle: se avisa en vez de recargar.
      const willReload = hangAction(readReloadMark(), now) === 'reload' && writeReloadMark(now);
      track('storage_hang', { trigger, action: willReload ? 'reload' : 'notice' });
      if (willReload) {
        reload();
      } else if (!noticed) {
        noticed = true;
        useToastStore.getState().show(STORAGE_HANG_NOTICE, { tone: 'error' });
      }
    };

    const check = async (trigger: CheckTrigger) => {
      // En segundo plano el sistema frena los temporizadores: una sonda ahí daría falsos cuelgues.
      if (checking || document.visibilityState !== 'visible') return;
      checking = true;
      try {
        const health = await checkIndexedDb();
        if (stopped || health !== 'hung' || document.visibilityState !== 'visible') return;
        onHang(trigger);
      } finally {
        checking = false;
      }
    };

    const onVisibility = () => void check('visible');
    void check('start');
    const interval = setInterval(() => void check('interval'), CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reload]);
}
