// Intereses y seguro de la cuota de un crédito (CLAUDE.md §5.6; Etapa 2, PR 9, D1 y D13). Funciones puras.
//
// POR QUÉ: la cuota que se paga al banco no baja el saldo completo. Una parte son intereses (y, si el
// crédito lo cobra, un seguro); solo el resto (el capital) amortiza. Antes el crédito bajaba la cuota
// entera y su saldo quedaba por debajo del real mes a mes. Ahora el abono sigue siendo UNO solo: la
// cuenta baja la cuota completa (`amount`) y el crédito baja `amount − financeCost`.
//
// El cálculo es solo un PRELLENADO editable: el extracto del banco manda. Para tasas variables o UVR,
// Cuadrar es la válvula (D1).
import type { Loan, TransactionDraft } from './types';

/** Un número usable como pesos (finito y > 0); si no, 0. */
function positiveOrZero(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Intereses del mes de un crédito: saldo actual × tasa mensual, redondeado a pesos. La tasa mensual
 * es `annualRate / 12`, la misma convención de `loanProjection` (D1: no introducir otra). Sin tasa
 * (o en 0) o sin saldo pendiente, no hay intereses: el crédito funciona como antes.
 */
export function loanMonthlyInterest(loan: Pick<Loan, 'cachedBalance' | 'annualRate'>): number {
  const balance = positiveOrZero(loan.cachedBalance);
  const annualRate = positiveOrZero(loan.annualRate);
  return Math.round((balance * annualRate) / 12);
}

/**
 * Costo financiero sugerido para un abono de `amount` pesos: intereses del mes + seguro mensual.
 * Tope (D1): nunca pasa del abono, así el capital queda en 0 y nunca negativo.
 */
export function suggestedFinanceCost(
  loan: Pick<Loan, 'cachedBalance' | 'annualRate' | 'monthlyInsurance'>,
  amount: number,
): number {
  const payment = positiveOrZero(amount);
  const cost = loanMonthlyInterest(loan) + Math.round(positiveOrZero(loan.monthlyInsurance));
  return Math.min(cost, payment);
}

/**
 * Cuánto baja el saldo del crédito un abono: el abono menos intereses y seguro, nunca negativo. Sin
 * costo financiero (ausente o null), todo el abono es capital.
 */
export function loanPrincipal(txn: Pick<TransactionDraft, 'amount' | 'financeCost'>): number {
  return Math.max(0, txn.amount - positiveOrZero(txn.financeCost));
}

/** ¿Es un abono a un crédito? Solo ahí tiene sentido un costo financiero. */
export function isLoanPayment(txn: Pick<TransactionDraft, 'type' | 'destination'>): boolean {
  return txn.type === 'debt_payment' && txn.destination?.kind === 'loan';
}

/**
 * Intereses y seguros pagados dentro de las cuotas de los créditos (D13): lo que los reportes suman a
 * "Costos del banco". Esa categoría y su reporte llegan en el PR 10; aquí queda el cálculo. Solo
 * cuenta abonos a crédito (en otro movimiento el campo no es válido).
 */
export function totalFinanceCost(transactions: TransactionDraft[]): number {
  return transactions
    .filter(isLoanPayment)
    .reduce((sum, t) => sum + positiveOrZero(t.financeCost), 0);
}
