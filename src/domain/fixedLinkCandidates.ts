// "Ya lo anoté" (D2, Etapa 2, PR 5). Lógica PURA.
//
// Antes, un fijo se podía marcar "ya estaba pagado (sin movimiento)": quedaba pagado sin que ningún
// movimiento lo respaldara, y si el dueño sí lo había anotado a mano, ese gasto contaba aparte del fijo.
// Ahora se enlaza con el movimiento que ya anotó: el fijo queda pagado con ESE movimiento, sin crear
// otro ni tocar saldos.
import { addMonths, transactionPeriodMonth } from '../lib/date';
import { isPesoAccount } from './accountCurrency';
import type { Account, FixedObligationMonthly, Transaction } from './types';

type LinkableFixed = Pick<
  FixedObligationMonthly,
  'month' | 'payKind' | 'categoryId' | 'debtTargetId' | 'budgetedAmount'
>;

type LinkAccount = Pick<Account, 'id' | 'foreignCurrency'>;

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
 * - sin enlace a otro fijo (un movimiento paga un solo fijo);
 * - que no salieron de una cuenta en divisa: los fijos se pagan en pesos (§5.1) y el fijo toma el medio
 *   del movimiento. Las tarjetas no entran en la regla (cobran en cualquier moneda).
 * Orden: primero los de la misma categoría (o deuda), luego los del mismo mes y, al final, el monto
 * más cercano al del fijo.
 */
export function fixedLinkCandidates(
  fixed: LinkableFixed,
  transactions: Transaction[],
  accounts: LinkAccount[] = [],
): Transaction[] {
  const foreignAccountIds = new Set(accounts.filter((a) => !isPesoAccount(a)).map((a) => a.id));
  const fromForeignAccount = (t: Transaction): boolean =>
    t.source?.kind === 'account' && foreignAccountIds.has(t.source.id);
  const isDebt = fixed.payKind === 'debt_payment';
  const wantedType = isDebt ? 'debt_payment' : 'expense';
  const sameCategory = (t: Transaction): boolean => !isDebt && t.categoryId === fixed.categoryId;
  const amountDistance = (t: Transaction): number => Math.abs(t.amount - fixed.budgetedAmount);

  return transactions
    .filter((t) => t.type === wantedType && !t.fixedMonthlyId && !fromForeignAccount(t))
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

/**
 * Por qué un fijo YA NO se puede enlazar con un movimiento (mensaje para la pantalla), o `null` si se
 * puede. Se evalúa con las copias recién leídas, no con las del modal, que pueden estar viejas: mientras
 * estaba abierto, el auto-pago u otro dispositivo pudo pagar el fijo o enlazar el movimiento. Enlazar
 * encima dejaría huérfano el movimiento del pago anterior y la plata saldría dos veces.
 * `sourceAccount` es la cuenta de la que salió el movimiento (si salió de una cuenta y se pudo leer).
 */
export function fixedLinkError(
  fixed: Pick<FixedObligationMonthly, 'status'> | null,
  txn: Pick<Transaction, 'fixedMonthlyId'> | null,
  sourceAccount: Pick<Account, 'name' | 'foreignCurrency'> | null = null,
): string | null {
  if (!fixed) return 'Este fijo ya no existe.';
  if (fixed.status === 'paid') {
    return 'Este fijo ya está pagado. Para enlazarlo con otro movimiento, primero deshaz su pago.';
  }
  if (!txn) return 'Ese movimiento ya no existe.';
  if (txn.fixedMonthlyId) return 'Ese movimiento ya está enlazado a otro fijo.';
  if (sourceAccount && !isPesoAccount(sourceAccount)) {
    return (
      `Ese movimiento salió de ${sourceAccount.name}, una cuenta en ` +
      `${sourceAccount.foreignCurrency}, y los fijos se pagan en pesos: no se puede enlazar.`
    );
  }
  return null;
}
