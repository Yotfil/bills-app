import { useEffect } from 'react';
import { checkFirestoreCache } from '../../data/firestoreCacheProbe';
import { checkIndexedDb } from '../../data/indexedDbProbe';
import { track } from '../../data/usageTracker';
import { hangAction, isStorageBroken, type StorageHealth } from '../../domain/storageHang';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';

/** Cada cuánto se revisa mientras la app está a la vista. */
const CHECK_EVERY_MS = 30_000;
// Cuándo se recargó por un cuelgue (sessionStorage: sobrevive a la recarga, no al cierre de la app).
const RELOAD_MARK_KEY = 'storage-hang-reload-at';

export const STORAGE_HANG_NOTICE =
  'La app no puede leer sus datos en este dispositivo. Ciérrala del todo y vuelve a abrirla. Lo que anotes ahora podría no guardarse.';

/** Qué provocó la revisión. Va al registro de uso (solo este código, sin datos del usuario). */
type CheckTrigger = 'start' | 'visible' | 'focus' | 'interval';
/** Qué sonda lo vio: IndexedDB directo o la caché de Firestore. También va al registro de uso. */
type ProbeSource = 'idb' | 'firestore';

function readReloadMark(): number | null {
  try {
    const raw = sessionStorage.getItem(RELOAD_MARK_KEY);
    const at = raw === null ? NaN : Number(raw);
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}

function clearReloadMark(): void {
  try {
    sessionStorage.removeItem(RELOAD_MARK_KEY);
  } catch {
    // Sin sessionStorage no había marca que borrar.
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
 * Revisa al abrir, al volver a la app o recuperar el foco y cada 30 s mientras está a la vista, con
 * DOS sondas: IndexedDB directo y la caché de Firestore (con sesión iniciada). Cuenta como roto no
 * responder, o responder con error después de haber funcionado (`isStorageBroken`).
 *
 * Seguro contra el bucle: si recargó y SIGUE roto (ninguna revisión sana desde la recarga), no vuelve
 * a recargar en menos de un minuto y deja un aviso fijo. En cuanto una revisión sale sana, el seguro
 * se levanta: un cuelgue nuevo recarga de inmediato. Se monta una vez en la raíz.
 */
export function useStorageHangWatch(reload: () => void = reloadPage): void {
  useEffect(() => {
    let checking = false;
    let stopped = false;
    let noticed = false;

    // Qué sondas ya respondieron bien en esta carga. La de Firestore lee el documento de UN usuario:
    // si entra otro, su documento puede no estar aún en caché y ese error no es un cuelgue.
    let idbWasOk = false;
    let firestoreOkUid: string | null = null;
    const onHang = (trigger: CheckTrigger, source: ProbeSource, health: StorageHealth) => {
      const now = Date.now();
      // Sin poder guardar la marca no hay cómo evitar el bucle: se avisa en vez de recargar.
      const willReload = hangAction(readReloadMark(), now) === 'reload' && writeReloadMark(now);
      track('storage_hang', {
        trigger,
        source,
        kind: health === 'hung' ? 'hung' : 'error',
        action: willReload ? 'reload' : 'notice',
      });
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
        const uid = useSessionStore.getState().user?.uid ?? null;
        const [idb, firestore] = await Promise.all([
          checkIndexedDb(),
          uid ? checkFirestoreCache(uid) : null,
        ]);
        if (stopped || document.visibilityState !== 'visible') return;
        const idbBroken = isStorageBroken(idb, idbWasOk);
        const firestoreBroken =
          firestore !== null && isStorageBroken(firestore, firestoreOkUid === uid);
        if (idb === 'ok') idbWasOk = true;
        if (firestore === 'ok') firestoreOkUid = uid;
        if (idbBroken) onHang(trigger, 'idb', idb);
        else if (firestoreBroken && firestore) onHang(trigger, 'firestore', firestore);
        else if (idb === 'ok' && firestore === 'ok') {
          // Todo responde: la recarga anterior (si la hubo) sirvió. Se borra su marca para que un
          // cuelgue NUEVO vuelva a recargar aunque llegue enseguida. El seguro contra el bucle solo
          // debe frenar el caso "recargó y sigue roto", que nunca pasa por aquí.
          clearReloadMark();
          noticed = false;
        }
      } finally {
        checking = false;
      }
    };

    const onVisibility = () => void check('visible');
    // Al cerrarse una ventana del sistema (p.ej. la de guardar un archivo) la página no cambia de
    // visibilidad, pero sí suele recuperar el foco.
    const onFocus = () => void check('focus');
    void check('start');
    const interval = setInterval(() => void check('interval'), CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);
    return () => {
      stopped = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
    };
  }, [reload]);
}
