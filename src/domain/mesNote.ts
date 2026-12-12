// Nota de la tarjeta "Fijos del mes" de Mes (Etapa 3, PR 3; decisión del dueño, 2026-12-11). Lógica PURA.
//
// La maqueta dice "Lo que falta ya está descontado de tu disponible", pero el disponible real solo
// descuenta los fijos del mes EN CURSO que salen de cuentas (D16): no los que van con tarjeta (suben su
// deuda) ni los de otros meses. La nota dice cuánto de lo que falta por salir sí está descontado, con el
// mismo número que usa el disponible (`committedFromAccounts`).
import { committedFromAccounts } from './disponible';
import { isUnpaidFixed } from './mesFixeds';
import type { MesUnpaidNoteInput } from './MesUnpaidNoteInput';

export type { MesUnpaidNoteInput } from './MesUnpaidNoteInput';

export type MesUnpaidNote =
  // Todo lo que falta sale de cuentas: ya está descontado.
  | { kind: 'all_discounted' }
  // Solo una parte está descontada; `hasCard` = el resto (o parte de él) va con tarjeta.
  | { kind: 'partly_discounted'; discounted: number; hasCard: boolean }
  // Todo lo que falta va con tarjeta: no baja el disponible.
  | { kind: 'card_only' };

/**
 * Qué decir de lo que falta por salir frente al disponible real, o null si no hay nada cierto que decir:
 * otro mes (el disponible es de hoy), nada por pagar, o nada descontado sin que todo vaya con tarjeta (un
 * fijo que sale de una bolsa de ahorro o de una cuenta en divisa).
 */
export function mesUnpaidNote({
  monthFixeds,
  month,
  currentMonth,
  accounts,
}: MesUnpaidNoteInput): MesUnpaidNote | null {
  if (month !== currentMonth) return null;
  const unpaid = monthFixeds.filter((f) => f.month === month && isUnpaidFixed(f));
  const unpaidAmount = unpaid.reduce((sum, f) => sum + f.budgetedAmount, 0);
  if (unpaidAmount === 0) return null;

  const discounted = committedFromAccounts(monthFixeds, month, accounts);
  const byCard = unpaid
    .filter((f) => f.paymentMethod.kind === 'card')
    .reduce((sum, f) => sum + f.budgetedAmount, 0);

  if (discounted === unpaidAmount) return { kind: 'all_discounted' };
  if (discounted > 0) return { kind: 'partly_discounted', discounted, hasCard: byCard > 0 };
  if (byCard === unpaidAmount) return { kind: 'card_only' };
  return null;
}
