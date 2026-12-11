import type { TransactionDraft } from './types';

// Lo "sin explicar" de un mes (D7): los cuadres con motivo "No sé" y su total. Genérico para que la lista
// conserve los ids de los movimientos (la UI los usa para abrirlos).
export interface UnexplainedSummary<T extends TransactionDraft = TransactionDraft> {
  // Suma de las diferencias en pesos, faltantes y sobrantes juntos, sin compensarlos.
  total: number;
  entries: T[];
}
