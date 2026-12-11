import {
  queueCuadre,
  undoCuadre,
  type CuadreRequest,
  type QueuedCuadre,
} from '../../../data/cuadreService';
import { track } from '../../../data/usageTracker';
import { describeError } from '../../../lib/firebaseError';
import { useToastStore } from '../../../store/toastStore';

/**
 * Guarda un cuadre SIN esperar al servidor (Etapa 2, PR 11), como Anotar: queda en el dispositivo al
 * instante y se confirma con un aviso con "Deshacer". Si el servidor lo rechaza después, se avisa.
 *
 * `save` resuelve cuando el cuadre ya está en el dispositivo y rechaza si no se pudo aplicar (p. ej. el
 * saldo cambió mientras se cuadraba): la hoja lo muestra como error y no se cierra.
 */
export function useCuadreSave() {
  const show = useToastStore((s) => s.show);

  function watchSync(synced: Promise<void>, step: 'save' | 'undo') {
    synced.catch((err: unknown) => {
      track('reconcile_error', { step, code: 'sync_failed' });
      show(`No se pudo guardar el cuadre en el servidor: ${describeError(err)}`, { tone: 'error' });
    });
  }

  function undo(uid: string, queued: QueuedCuadre) {
    track('reconcile_undo', { withMovement: queued.transactionId !== null });
    undoCuadre(uid, queued)
      .then(({ synced }) => {
        watchSync(synced, 'undo');
        show('Cuadre deshecho');
      })
      .catch((err: unknown) => {
        show(`No se pudo deshacer: ${describeError(err)}`, { tone: 'error' });
      });
  }

  /** Cuadra y avisa. `message` es el texto del aviso (p. ej. "Cuadrada · $4.200 sin explicar"). */
  async function save(uid: string, request: CuadreRequest, message: string): Promise<void> {
    const queued = await queueCuadre(uid, request);
    watchSync(queued.synced, 'save');
    show(message, { undo: () => undo(uid, queued) });
  }

  return { save };
}
