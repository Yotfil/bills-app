import type { Transaction } from '../../domain/types';

export interface EditTransactionModalProps {
  /** Movimiento a editar; `null` = modal cerrado. */
  transaction: Transaction | null;
  /** Se invoca al guardar, eliminar o cerrar. */
  onClose: () => void;
}
