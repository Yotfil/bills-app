import type { DocumentData, DocumentReference, UpdateData } from 'firebase/firestore';

// Lo que comparten `WriteBatch` y `Transaction` de Firestore para escribir. El alta de un movimiento
// (su documento + su efecto en los saldos) va en un lote cuando debe funcionar sin red, o dentro de
// una transacción cuando antes hay que releer algo del servidor (auto-pago idempotente, Etapa 2, PR 3).
export interface LedgerWriter {
  set(ref: DocumentReference, data: DocumentData): unknown;
  update(ref: DocumentReference, data: UpdateData<DocumentData>): unknown;
}
