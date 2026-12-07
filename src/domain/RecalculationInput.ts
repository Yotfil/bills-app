import type { Account, CreditCard, Loan, TransactionDraft } from './types';

// Lo que necesita el plan de Recalcular: todas las entidades con saldo y todos los movimientos.
export interface RecalculationInput {
  accounts: Account[];
  cards: CreditCard[];
  loans: Loan[];
  transactions: TransactionDraft[];
}
