import type { CuadreReason, LedgerEntityKind } from '../../../domain/types';

export interface CuadreReasonPickerProps {
  kind: LedgerEntityKind;
  reasons: CuadreReason[];
  value: CuadreReason | null;
  onChange: (reason: CuadreReason) => void;
}
