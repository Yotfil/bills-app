import type { Account, CreditCard, Loan } from './types';

// Entidades que el auto-pago necesita para decidir si un fijo se puede pagar (D9, Etapa 2, PR 3):
// su medio (cuenta o tarjeta) y, si es un abono, su deuda destino. Incluye las archivadas.
export interface AutoPayContext {
  accounts: Account[];
  cards: CreditCard[];
  loans: Loan[];
}
