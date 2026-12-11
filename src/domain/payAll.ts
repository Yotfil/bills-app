// "Pagar los del mes" (Etapa 3, D20). Lógica PURA: qué fijos entran premarcados en la hoja y por qué uno no
// se puede pagar. El pago en sí (una transacción por fijo que lo relee, T4) va en la capa de datos (PR 5).
import { autoPaySkipReason } from './autoPay';
import { isUnpaidFixed } from './mesFixeds';
import type { FixedObligationMonthly } from './types';
import type { AutoPayContext } from './AutoPayContext';
import type { AutoPaySkipReason } from './AutoPaySkip';

// Por qué un fijo no se puede pagar en el lote: los motivos del auto-pago (D9) más uno propio, un monto
// que no es un entero de pesos (negativo, con decimales o vacío). El de $0 sigue siendo `zero_amount`.
export type PayAllProblem = AutoPaySkipReason | 'invalid_amount';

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
  return fixeds
    .filter((f) => f.month === month && isUnpaidFixed(f) && f.autoPayDay == null)
    .sort((a, b) => compareByDayThenName(a, b, dayOf));
}

/** Orden de la lista: por día (un fijo sin día va después de los que tienen) y, a igual día, por nombre. */
function compareByDayThenName(
  a: FixedObligationMonthly,
  b: FixedObligationMonthly,
  dayOf: (fixed: FixedObligationMonthly) => number | null,
): number {
  const dayA = dayOf(a);
  const dayB = dayOf(b);
  if (dayA !== dayB) {
    if (dayA === null) return 1;
    if (dayB === null) return -1;
    return dayA - dayB;
  }
  return a.name.localeCompare(b.name, 'es');
}

/**
 * Por qué un fijo de la lista NO se puede pagar con el monto escrito (null = se puede). Son los mismos
 * motivos del auto-pago (D9), pero el monto es el que escribió el dueño: un fijo presupuestado en $0 se
 * puede pagar si se le escribe un monto. El monto debe ser un entero de pesos mayor que 0 (§3): $0 da
 * `zero_amount` y cualquier otro valor que no sea un entero positivo da `invalid_amount`.
 */
export function payAllItemProblem(
  fixed: FixedObligationMonthly,
  amount: number,
  context: AutoPayContext,
): PayAllProblem | null {
  if (amount === 0) return 'zero_amount';
  if (!Number.isInteger(amount) || amount < 0) return 'invalid_amount';
  return autoPaySkipReason({ ...fixed, budgetedAmount: amount }, context);
}
