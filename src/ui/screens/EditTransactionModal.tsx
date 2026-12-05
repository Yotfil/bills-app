import { Modal } from '../components/Modal';
import { TransactionForm } from './TransactionForm';
import { useSessionStore } from '../../store/sessionStore';
import { deleteTransaction } from '../../data/transactionService';
import { track } from '../../data/usageTracker';
import type { Transaction } from '../../domain/types';
import type { EditTransactionModalProps } from './EditTransactionModalProps';

// Editar o eliminar un movimiento (§8.2). Es el mismo modal desde el Registro, desde los movimientos
// de una cuenta o tarjeta y desde "Lo último que anotaste" en Anotar. Editar o eliminar recalcula
// los saldos afectados (§9.3): de eso se encarga la capa de datos.
export function EditTransactionModal({ transaction, onClose }: EditTransactionModalProps) {
  const uid = useSessionStore((s) => s.user?.uid);

  async function handleDelete(txn: Transaction) {
    if (!uid) return;
    if (!confirm('¿Eliminar este movimiento? Se revertirá su efecto en los saldos.')) return;
    await deleteTransaction(uid, txn.id);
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
            onClick={() => handleDelete(transaction)}
            className="rounded-xl border border-red-200 py-2.5 text-sm font-medium text-red-600"
          >
            Eliminar movimiento
          </button>
        </div>
      )}
    </Modal>
  );
}
