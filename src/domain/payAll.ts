// "Pagar los del mes" (Etapa 3, D20). Lógica PURA: qué fijos entran premarcados en la hoja y por qué uno no
// se puede pagar. El pago en sí (una transacción por fijo que lo relee, T4) va en la capa de datos (PR 5).
import { autoPaySkipReason } from './autoPay';
import { isUnpaidFixed } from './mesFixeds';
import type { FixedObligationMonthly } from './types';
import type { AutoPayContext } from './AutoPayContext';
import type { AutoPaySkipReason } from './AutoPaySkip';

/**
 * Los fijos que entran en "Pagar los del mes": los de `month` sin pagar que paga el dueño (sin día de
 * cobro automático) y que aplican este mes. Ordenados por día (los sin día al final) y luego por nombre.
 * El día llega como función: hoy un fijo que paga el dueño no tiene día; el PR 6 pasa `fixedDay` (T11).
 */
export function payAllCandidates(
  fixeds: FixedObligationMonthly[],
  month: string,
  dayOf: (fixed: FixedObligationMonthly) => number | null = () => null,
): FixedObligationMonthly[] {
  const byDay = (fixed: FixedObligationMonthly) => dayOf(fixed) ?? Number.POSITIVE_INFINITY;
  return fixeds
    .filter((f) => f.month === month && isUnpaidFixed(f) && f.autoPayDay == null)
    .sort((a, b) => byDay(a) - byDay(b) || a.name.localeCompare(b.name, 'es'));
}

/**
 * Por qué un fijo de la lista NO se puede pagar con el monto escrito (null = se puede). Son los mismos
 * motivos del auto-pago (D9), pero el monto es el que escribió el dueño: un fijo presupuestado en $0 se
 * puede pagar si se le escribe un monto. El monto debe ser un entero de pesos mayor que 0 (§3).
 */
export function payAllItemProblem(
  fixed: FixedObligationMonthly,
  amount: number,
  context: AutoPayContext,
): AutoPaySkipReason | null {
  if (!Number.isInteger(amount) || amount <= 0) return 'zero_amount';
  return autoPaySkipReason({ ...fixed, budgetedAmount: amount }, context);
}
