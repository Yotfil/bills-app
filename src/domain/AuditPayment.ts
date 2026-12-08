import type { Timestamp } from 'firebase/firestore';

// Un movimiento que dice pagar un fijo, tal como lo muestra el diagnóstico de Recalcular (Etapa 2, PR 6).
export interface AuditPayment {
  id: string;
  concept: string;
  date: Timestamp;
  amount: number;
  // El fijo está pagado y apunta a este movimiento (`transactionId`): es el pago que el fijo reconoce.
  linkedToFixed: boolean;
  // Lo anotó el dueño y lo enlazó con "Ya lo anoté": borrarlo quitaría un gasto real.
  linkedByOwner: boolean;
}
