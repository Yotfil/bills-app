// "Ya lo anoté" (D2, Etapa 2, PR 5). Lógica PURA.
//
// Antes, un fijo se podía marcar "ya estaba pagado (sin movimiento)": quedaba pagado sin que ningún
// movimiento lo respaldara, y si el dueño sí lo había anotado a mano, ese gasto contaba aparte del fijo.
// Ahora se enlaza con el movimiento que ya anotó: el fijo queda pagado con ESE movimiento, sin crear
// otro ni tocar saldos.
import { addMonths, transactionPeriodMonth } from '../lib/date';
import type { FixedObligationMonthly, Transaction } from './types';

type LinkableFixed = Pick<
  FixedObligationMonthly,
  'month' | 'payKind' | 'categoryId' | 'debtTargetId' | 'budgetedAmount'
>;

/** Distancia en meses entre el mes contable del movimiento y el del fijo (0, 1 o null si es más). */
function monthDistance(txn: Transaction, month: string): number | null {
  const txnMonth = transactionPeriodMonth(txn);
  if (txnMonth === month) return 0;
  if (txnMonth === addMonths(month, -1) || txnMonth === addMonths(month, 1)) return 1;
  return null;
}

/**
 * Movimientos a los que se puede enlazar un fijo:
 * - del mes del fijo o de un mes vecino (su mes contable): el arriendo de enero se paga el 30 de
 *   diciembre, y la luz de diciembre a veces el 2 de enero;
 * - del tipo compatible: gasto ↔ fijo de gasto, abono ↔ fijo de abono, y un abono solo a LA deuda del
 *   fijo (enlazar la cuota del carro con un abono a la tarjeta la mostraría pagada sin que el crédito
 *   baje);
 * - sin enlace a otro fijo (un movimiento paga un solo fijo).
 * Orden: primero los de la misma categoría (o deuda), luego los del mismo mes y, al final, el monto
 * más cercano al del fijo.
 */
export function fixedLinkCandidates(
  fixed: LinkableFixed,
  transactions: Transaction[],
): Transaction[] {
  const isDebt = fixed.payKind === 'debt_payment';
  const wantedType = isDebt ? 'debt_payment' : 'expense';
  const sameCategory = (t: Transaction): boolean => !isDebt && t.categoryId === fixed.categoryId;
  const amountDistance = (t: Transaction): number => Math.abs(t.amount - fixed.budgetedAmount);

  return transactions
    .filter((t) => t.type === wantedType && !t.fixedMonthlyId)
    .filter((t) => !isDebt || !fixed.debtTargetId || t.destination?.id === fixed.debtTargetId)
    .map((t) => ({ t, months: monthDistance(t, fixed.month) }))
    .filter((c): c is { t: Transaction; months: number } => c.months !== null)
    .sort(
      (a, b) =>
        Number(sameCategory(b.t)) - Number(sameCategory(a.t)) ||
        a.months - b.months ||
        amountDistance(a.t) - amountDistance(b.t),
    )
    .map((c) => c.t);
}
