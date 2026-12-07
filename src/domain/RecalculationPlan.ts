import type { BalanceChange } from './BalanceChange';
import type { LedgerPatch } from './LedgerPatch';

// Resultado de comparar las cachés con los movimientos (Etapa 2, PR 6): lo que se muestra en la vista
// previa (`changes`) y lo que se escribiría al confirmar (`patches`).
export interface RecalculationPlan {
  changes: BalanceChange[];
  // Semillas que faltaban (entidades creadas antes de guardarlas): se deducen del valor actual y se
  // guardan para que el próximo recálculo pueda detectar un desfase. No cambian ningún saldo.
  seedBackfills: number;
  patches: LedgerPatch[];
}
