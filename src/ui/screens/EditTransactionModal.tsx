import { useRef, useState } from 'react';
import { Modal } from '../components/Modal';
import { TransactionForm } from './TransactionForm';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';
import { useQueuedTransactionSave } from '../hooks/useQueuedTransactionSave';
import { track } from '../../data/usageTracker';
import { describeError } from '../../lib/firebaseError';
import type { Transaction } from '../../domain/types';
import type { EditTransactionModalProps } from './EditTransactionModalProps';

// Editar o eliminar un movimiento (§8.2). Es el mismo modal desde el Registro, desde los movimientos
// de una cuenta o tarjeta y desde "Lo último que anotaste" en Anotar. Editar o eliminar recalcula
// los saldos afectados (§9.3): de eso se encarga la capa de datos. Ninguno espera al servidor
// (§16.1): el modal se cierra en cuanto el cambio está en el dispositivo.
export function EditTransactionModal({ transaction, onClose }: EditTransactionModalProps) {
  const uid = useSessionStore((s) => s.user?.uid);
  const show = useToastStore((s) => s.show);
  const { saveDelete } = useQueuedTransactionSave();
  // Doble toque: antes de aplicarse, el borrado lee el movimiento (con red, del servidor). Un segundo
  // "Eliminar" en ese rato revertiría los saldos dos veces. El ref corta al instante; el estado solo
  // apaga el botón.
  const deletingRef = useRef(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete(txn: Transaction) {
    if (!uid || deletingRef.current) return;
    if (!confirm('¿Eliminar este movimiento? Se revertirá su efecto en los saldos.')) return;
    deletingRef.current = true;
    setDeleting(true);
    try {
      await saveDelete(uid, txn.id);
    } catch (err) {
      show(`No se pudo eliminar: ${describeError(err)}`, { tone: 'error' });
      return;
    } finally {
      deletingRef.current = false;
      setDeleting(false);
    }
    track('txn_delete', { type: txn.type });
    onClose();
  }

  return (
    <Modal open={!!transaction} title="Editar movimiento" onClose={onClose}>
      {transaction && (
        <div className="flex flex-col gap-4">
          <TransactionForm existing={transaction} onDone={onClose} />
          <button
            data-track="movimiento_eliminar"
            type="button"
            disabled={deleting}
            onClick={() => handleDelete(transaction)}
            className="rounded-xl border border-red-200 py-2.5 text-sm font-medium text-red-600 disabled:opacity-50"
          >
            {deleting ? 'Eliminando…' : 'Eliminar movimiento'}
          </button>
        </div>
      )}
    </Modal>
  );
}
