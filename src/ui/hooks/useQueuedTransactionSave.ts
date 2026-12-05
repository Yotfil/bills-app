import {
  queueTransaction,
  queueTransactionDelete,
  queueTransactionEdit,
} from '../../data/transactionService';
import { track } from '../../data/usageTracker';
import { describeError } from '../../lib/firebaseError';
import { useToastStore } from '../../store/toastStore';
import type { TransactionDraft } from '../../domain/types';
import type { CaptureMetricsOptions } from './CaptureMetricsOptions';

/** Dónde se anotó (registro de uso): va en los eventos solo si se indica, como en `useCaptureMetrics`. */
type Surface = CaptureMetricsOptions['surface'];
const withSurface = (surface: Surface) => (surface ? { surface } : {});

/**
 * Guarda movimientos SIN esperar al servidor (CLAUDE.md §16.1): el movimiento queda en el
 * dispositivo al instante, se confirma con un aviso y, si es nuevo, con "Deshacer". La
 * sincronización sigue sola; si el servidor la rechaza, se avisa con un aviso de error.
 *
 * Las promesas de `saveNew`/`saveEdit`/`saveDelete` resuelven cuando el movimiento ya está en el dispositivo, y
 * rechazan si no se pudo ni siquiera aplicar (p.ej. un movimiento inválido): el formulario lo
 * muestra como error y no se cierra.
 */
export function useQueuedTransactionSave() {
  const show = useToastStore((s) => s.show);

  /** Avisa si el servidor rechaza algo que ya se mostró como guardado. Nunca queda sin manejar. */
  function watchSync(
    synced: Promise<void>,
    mode: 'new' | 'edit' | 'undo' | 'delete',
    surface?: Surface,
  ) {
    synced.catch((err: unknown) => {
      track('capture_error', { mode, ...withSurface(surface), code: 'sync_failed' });
      const action = mode === 'delete' ? 'eliminar' : 'guardar';
      show(`No se pudo ${action} en el servidor: ${describeError(err)}`, { tone: 'error' });
    });
  }

  function undoCreate(uid: string, id: string, type: TransactionDraft['type'], surface: Surface) {
    track('capture_undo', { type, ...withSurface(surface) });
    queueTransactionDelete(uid, id)
      .then(({ synced }) => {
        watchSync(synced, 'undo', surface);
        show('Movimiento deshecho');
      })
      .catch((err: unknown) => {
        show(`No se pudo deshacer: ${describeError(err)}`, { tone: 'error' });
      });
  }

  /**
   * Crea un movimiento. `label` es lo que dice el aviso (p.ej. "Café $9.500"); `surface`, desde qué
   * pantalla se anotó (para separar en el registro de uso sus "Deshacer" y errores de sincronización).
   */
  async function saveNew(
    uid: string,
    draft: TransactionDraft,
    label: string,
    surface?: Surface,
  ): Promise<void> {
    const { id, synced } = queueTransaction(uid, draft);
    if (draft.budgetBoosts?.length) {
      // Un ingreso que sube presupuestos aplica esos aumentos cuando el servidor confirma el
      // movimiento. Aquí sí se espera, para que cerrar la app en ese momento no los deje a medias
      // (caso poco frecuente). Si falla, el formulario muestra el error.
      await synced;
    } else {
      watchSync(synced, 'new', surface);
    }
    show(`Guardado · ${label}`, { undo: () => undoCreate(uid, id, draft.type, surface) });
  }

  /** Edita un movimiento existente. */
  async function saveEdit(uid: string, id: string, draft: TransactionDraft): Promise<void> {
    const { synced, touchesBudgets } = await queueTransactionEdit(uid, id, draft);
    // Si el movimiento viejo o el nuevo traen aumentos de presupuesto: mismo motivo que en `saveNew`.
    if (touchesBudgets) await synced;
    else watchSync(synced, 'edit');
    show('Cambios guardados');
  }

  /**
   * Elimina un movimiento. Resuelve cuando ya se aplicó en el dispositivo (sus saldos se revierten al
   * instante); si el servidor luego lo rechaza, avisa. Rechaza si ni siquiera se pudo aplicar.
   */
  async function saveDelete(uid: string, id: string): Promise<void> {
    const { synced, touchesBudgets } = await queueTransactionDelete(uid, id);
    // Un ingreso que subió presupuestos los devuelve cuando el servidor confirma el borrado: mismo
    // motivo que en `saveNew` para esperar (que cerrar la app no deje el tope inflado).
    if (touchesBudgets) await synced;
    else watchSync(synced, 'delete');
    show('Movimiento eliminado');
  }

  return { saveNew, saveEdit, saveDelete };
}
