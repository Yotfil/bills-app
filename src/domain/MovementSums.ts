import type { RecomputedBalances } from './RecomputedBalances';

// Σ de los deltas de todos los movimientos, sin semilla, por entidad y por moneda (plan de Recalcular).
export interface MovementSums {
  cop: RecomputedBalances;
  foreignAccounts: Record<string, number>; // cuenta → monto en su divisa
  foreignCards: Record<string, Record<string, number>>; // tarjeta → moneda → deuda
}
