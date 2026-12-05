import {
  queueTransaction,
  queueTransactionDelete,
  queueTransactionEdit,
} from '../../data/transactionService';
import { track } from '../../data/usageTracker';
import { describeError } from '../../lib/firebaseError';
import { useToastStore } from '../../store/toastStore';
import type { TransactionDraft } from '../../domain/types';

/**
 * Guarda movimientos SIN esperar al servidor (CLAUDE.md §16.1): el movimiento queda en el
 * dispositivo al instante, se confirma con un aviso y, si es nuevo, con "Deshacer". La
 * sincronización sigue sola; si el servidor la rechaza, se avisa con un aviso de error.
 *
 * Las promesas de `saveNew`/`saveEdit` resuelven cuando el movimiento ya está en el dispositivo, y
 * rechazan si no se pudo ni siquiera aplicar (p.ej. un movimiento inválido): el formulario lo
 * muestra como error y no se cierra.
 */
export function useQueuedTransactionSave() {
  const show = useToastStore((s) => s.show);

  /** Avisa si el servidor rechaza algo que ya se mostró como guardado. Nunca queda sin manejar. */
  function watchSync(synced: Promise<void>, mode: 'new' | 'edit' | 'undo') {
    synced.catch((err: unknown) => {
      track('capture_error', { mode, code: 'sync_failed' });
      show(`No se pudo guardar en el servidor: ${describeError(err)}`, { tone: 'error' });
    });
  }

  function undoCreate(uid: string, id: string, type: TransactionDraft['type']) {
    track('capture_undo', { type });
    queueTransactionDelete(uid, id)
      .then(({ synced }) => {
        watchSync(synced, 'undo');
        show('Movimiento deshecho');
      })
      .catch((err: unknown) => {
        show(`No se pudo deshacer: ${describeError(err)}`, { tone: 'error' });
      });
  }

  /** Crea un movimiento. `label` es lo que dice el aviso (p.ej. "Café $9.500"). */
  async function saveNew(uid: string, draft: TransactionDraft, label: string): Promise<void> {
    const { id, synced } = queueTransaction(uid, draft);
    if (draft.budgetBoosts?.length) {
      // Un ingreso que sube presupuestos aplica esos aumentos cuando el servidor confirma el
      // movimiento. Aquí sí se espera, para que cerrar la app en ese momento no los deje a medias
      // (caso poco frecuente). Si falla, el formulario muestra el error.
      await synced;
    } else {
      watchSync(synced, 'new');
    }
    show(`Guardado · ${label}`, { undo: () => undoCreate(uid, id, draft.type) });
  }

  /** Edita un movimiento existente. */
  async function saveEdit(uid: string, id: string, draft: TransactionDraft): Promise<void> {
    const { synced } = await queueTransactionEdit(uid, id, draft);
    // Editar un ingreso puede revertir y reaplicar aumentos de presupuesto: mismo motivo que en
    // `saveNew` (aunque el ingreso nuevo no traiga aumentos, el viejo pudo tenerlos).
    if (draft.type === 'income') await synced;
    else watchSync(synced, 'edit');
    show('Cambios guardados');
  }

  return { saveNew, saveEdit };
}
