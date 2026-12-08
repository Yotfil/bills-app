// Proyección de fecha estimada de pago de un crédito (CLAUDE.md §5.6). Función pura.
//   - Sin tasa: aproximación simple = ceil(saldo / cuota) meses.
//   - Con tasa: usa la fórmula de amortización (más precisa). Si la cuota no cubre ni el
//     interés mensual, el crédito nunca se paga → null.
//   - El seguro mensual (Etapa 2, PR 9, D1) sale de la cuota pero no baja el saldo: solo amortiza la
//     cuota sin el seguro.
import type { Loan } from './types';

/**
 * Número de meses estimados para saldar el crédito. Devuelve null si no se puede proyectar
 * (cuota sin el seguro <= 0, o insuficiente para cubrir el interés con tasa).
 */
export function estimatePayoffMonths(loan: Loan): number | null {
  const { cachedBalance: balance, annualRate } = loan;
  const insurance = loan.monthlyInsurance && loan.monthlyInsurance > 0 ? loan.monthlyInsurance : 0;
  const payment = loan.monthlyPayment - insurance; // lo que de verdad paga intereses y capital
  if (balance <= 0) return 0;
  if (payment <= 0) return null;

  // Sin tasa (o tasa 0): aproximación lineal.
  if (!annualRate || annualRate <= 0) {
    return Math.ceil(balance / payment);
  }

  // Con tasa: amortización. r = tasa mensual.
  const r = annualRate / 12;
  if (payment <= balance * r) return null; // la cuota no cubre el interés → no se salda
  const months = -Math.log(1 - (balance * r) / payment) / Math.log(1 + r);
  return Math.ceil(months);
}
