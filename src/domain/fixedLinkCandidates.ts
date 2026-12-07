// "Ya lo anoté" (D2, Etapa 2, PR 5). Lógica PURA.
//
// Antes, un fijo se podía marcar "ya estaba pagado (sin movimiento)": quedaba pagado sin que ningún
// movimiento lo respaldara, y si el dueño sí lo había anotado a mano, ese gasto contaba aparte del fijo.
// Ahora se enlaza con el movimiento que ya anotó: el fijo queda pagado con ESE movimiento, sin crear
// otro ni tocar saldos.
import { transactionPeriodMonth } from '../lib/date';
import type { FixedObligationMonthly, Transaction } from './types';

type LinkableFixed = Pick<
  FixedObligationMonthly,
  'month' | 'payKind' | 'categoryId' | 'debtTargetId' | 'budgetedAmount'
>;

/**
 * Movimientos a los que se puede enlazar un fijo:
 * - del MES del fijo (su mes contable: un pago adelantado de ese mes también cuenta);
 * - del tipo compatible: gasto ↔ fijo de gasto, abono ↔ fijo de abono;
 * - sin enlace a otro fijo (un movimiento paga un solo fijo).
 * Primero los que más se parecen: misma categoría (gasto) o misma deuda (abono); dentro de cada grupo,
 * el monto más cercano al del fijo.
 */
export function fixedLinkCandidates(
  fixed: LinkableFixed,
  transactions: Transaction[],
): Transaction[] {
  const wantedType = fixed.payKind === 'debt_payment' ? 'debt_payment' : 'expense';
  const sameTarget = (t: Transaction): boolean =>
    fixed.payKind === 'debt_payment'
      ? t.destination?.id === fixed.debtTargetId
      : t.categoryId === fixed.categoryId;
  const distance = (t: Transaction): number => Math.abs(t.amount - fixed.budgetedAmount);

  return transactions
    .filter(
      (t) =>
        t.type === wantedType && !t.fixedMonthlyId && transactionPeriodMonth(t) === fixed.month,
    )
    .sort((a, b) => Number(sameTarget(b)) - Number(sameTarget(a)) || distance(a) - distance(b));
}
