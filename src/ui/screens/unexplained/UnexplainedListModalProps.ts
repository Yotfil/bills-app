import type { Transaction } from '../../../domain/types';

export interface UnexplainedListModalProps {
  open: boolean;
  entries: Transaction[];
  total: number;
  onSelect: (txn: Transaction) => void;
  onClose: () => void;
}
