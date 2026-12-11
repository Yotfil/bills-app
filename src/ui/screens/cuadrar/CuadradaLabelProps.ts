import type { Timestamp } from 'firebase/firestore';
import type { LedgerEntityKind } from '../../../domain/types';

export interface CuadradaLabelProps {
  kind: LedgerEntityKind;
  cuadradaAt?: Timestamp | null;
}
