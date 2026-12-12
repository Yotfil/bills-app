import type { FixedObligationMonthly } from '../../../domain/types';

export interface FixedActionsSheetProps {
  fixed: FixedObligationMonthly | null; // null = hoja cerrada
  methodLabel: string; // nombre del medio de pago del fijo
  onClose: () => void;
  onPay: (fixed: FixedObligationMonthly) => void;
  onLink: (fixed: FixedObligationMonthly) => void;
  onNotApplicable: (fixed: FixedObligationMonthly) => void;
  onApplicable: (fixed: FixedObligationMonthly) => void;
  onRevert: (fixed: FixedObligationMonthly) => void;
  onDelete: (fixed: FixedObligationMonthly) => void;
}
