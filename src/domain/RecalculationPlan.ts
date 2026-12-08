import type { BalanceChange } from './BalanceChange';
import type { LedgerPatch } from './LedgerPatch';

// Resultado de comparar las cachés con los movimientos (Etapa 2, PR 6): lo que se muestra en la vista
// previa (`changes`) y lo que se escribiría al confirmar (`patches`).
export interface RecalculationPlan {
  changes: BalanceChange[];
  // Cuántas entidades no tenían su semilla (creadas antes de guardarla): se deduce del valor actual y se
  // guarda para que el próximo recálculo pueda detectar un desfase. No cambia ningún saldo. Cuenta
  // entidades, no campos: una tarjeta sin semilla en pesos ni en divisa cuenta una vez.
  seedBackfills: number;
  patches: LedgerPatch[];
}
