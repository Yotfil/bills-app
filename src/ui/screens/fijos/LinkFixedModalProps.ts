import type {
  Account,
  EntityRef,
  FixedObligationMonthly,
  Transaction,
} from '../../../domain/types';

export interface LinkFixedModalProps {
  open: boolean;
  fixed: FixedObligationMonthly | null;
  transactions: Transaction[]; // todos: el modal elige los candidatos (fixedLinkCandidates)
  accounts: Account[]; // para no ofrecer lo que salió de una cuenta en divisa (§5.1)
  methodLabel: (ref: EntityRef) => string; // nombre del medio de cada movimiento
  onClose: () => void;
  onConfirm: (txn: Transaction) => Promise<void>;
}
