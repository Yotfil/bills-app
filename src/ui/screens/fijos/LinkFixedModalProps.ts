import type { EntityRef, FixedObligationMonthly, Transaction } from '../../../domain/types';

export interface LinkFixedModalProps {
  open: boolean;
  fixed: FixedObligationMonthly | null;
  transactions: Transaction[]; // todos: el modal elige los candidatos (fixedLinkCandidates)
  methodLabel: (ref: EntityRef) => string; // nombre del medio de cada movimiento
  onClose: () => void;
  onConfirm: (txn: Transaction) => Promise<void>;
}
