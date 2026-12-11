// Valores DERIVADOS (CLAUDE.md §5.5, §5.6). No se persisten: se calculan al leer a partir de las
// cachés. Son funciones puras. El disponible real (número-héroe, §4) vive en `disponible.ts`.
//
// Tarjetas con deuda en divisa (decisión 2026-07-07): la deuda en divisa se convierte EN VIVO con la
// tasa del día, por eso el cupo disponible recibe la tabla de tasas.
import { cardTotalDebtCop } from './foreignBalance';
import type { CreditCard, Loan } from './types';
import type { ExchangeRateTable } from './ExchangeRateTable';

/**
 * Cupo disponible de una tarjeta = cupo total − deuda total (§5.5). En una tarjeta mixta la deuda
 * total incluye la parte en divisa convertida EN VIVO con la tasa del día, así que el disponible es
 * una APROXIMACIÓN que fluctúa con la tasa (`table = null` o tarjeta COP → solo `cachedDebt`).
 */
export function cardAvailableCredit(card: CreditCard, table: ExchangeRateTable | null = null): number {
  return card.creditLimit - cardTotalDebtCop(card, table);
}

/**
 * Progreso de amortización de un crédito = 1 − (saldo / monto original) (§5.6).
 * Acotado a [0, 1]. Si originalAmount es 0, no hay nada que amortizar → progreso 1.
 */
export function loanProgress(loan: Loan): number {
  if (loan.originalAmount <= 0) return 1;
  const raw = 1 - loan.cachedBalance / loan.originalAmount;
  return Math.min(1, Math.max(0, raw));
}
