// Auto-registro de gastos fijos en su día de cobro (CLAUDE.md §5.3). Lógica PURA. Sin servidor, el
// disparo ocurre al ABRIR la app: un fijo del mes en curso se auto-paga si tiene día configurado, hoy
// ya llegó o pasó ese día, sigue pendiente sin movimiento y no se auto-pagó ya este mes (guard
// `autoPaidAt`, que persiste tras "Deshacer pago" para no volver a dispararlo).
import type { EntityRef, FixedObligationMonthly } from './types';
import type { AutoPayContext } from './AutoPayContext';
import type { AutoPaySkip, AutoPaySkipReason } from './AutoPaySkip';

export type { AutoPayContext } from './AutoPayContext';
export type { AutoPayOutcome, AutoPaySkip, AutoPaySkipReason } from './AutoPaySkip';

export function isAutoPayDue(
  fixed: FixedObligationMonthly,
  todayDay: number,
  daysInMonth = 31,
): boolean {
  if (fixed.autoPayDay == null) return false;
  if (fixed.status !== 'pending') return false;
  if (fixed.notApplicable) return false; // "Este mes no aplica" (D12): no se cobra este mes
  if (fixed.autoPaidAt) return false; // ya se auto-registró este mes (aunque se haya deshecho)
  // Ya tiene su movimiento: un pendiente así solo sale de una escritura a ciegas (un dispositivo con la
  // versión vieja que destinó un fijo ya pagado; sin "Destinado" se lee pendiente). Pagarlo lo duplicaría.
  if (fixed.transactionId) return false;
  // En meses cortos (p.ej. día 31 en febrero) se dispara el último día del mes.
  const effectiveDay = Math.min(fixed.autoPayDay, daysInMonth);
  return todayDay >= effectiveDay;
}

/** Días del mes 'YYYY-MM' (28 a 31). El día 0 del mes siguiente es el último de este. */
export function daysInMonthKey(month: string): number {
  const [year, monthNumber] = month.split('-').map(Number);
  return new Date(year ?? 1970, monthNumber ?? 1, 0).getDate();
}

/**
 * Fecha del auto-pago ('YYYY-MM-DD'): el día de cobro dentro del mes del fijo, NO el día en que se abre
 * la app (D9, Etapa 2, PR 3). Si la app se abre días después, el movimiento queda en el día en que de
 * verdad se cobró. En meses cortos, el último día del mes. null si el fijo no tiene día de cobro.
 */
export function autoPayDateInput(
  fixed: Pick<FixedObligationMonthly, 'month' | 'autoPayDay'>,
): string | null {
  if (fixed.autoPayDay == null) return null;
  const day = Math.min(fixed.autoPayDay, daysInMonthKey(fixed.month));
  return `${fixed.month}-${String(day).padStart(2, '0')}`;
}

/**
 * Por qué un fijo que toca auto-pagar NO se puede pagar solo (null = se puede). D9: antes un fijo así
 * fallaba (o se pagaba desde un medio archivado o en dólares); ahora se salta y se avisa.
 */
export function autoPaySkipReason(
  fixed: FixedObligationMonthly,
  { accounts, cards, loans }: AutoPayContext,
): AutoPaySkipReason | null {
  if (!(fixed.budgetedAmount > 0)) return 'zero_amount';

  const method = fixed.paymentMethod;
  if (fixed.payKind === 'debt_payment' && method.kind !== 'account')
    return 'debt_payment_from_card';
  if (method.kind === 'account') {
    const account = accounts.find((a) => a.id === method.id);
    if (!account || account.archived) return 'payment_method_unavailable';
    if (account.foreignCurrency) return 'payment_method_foreign';
  } else if (method.kind === 'card') {
    const card = cards.find((c) => c.id === method.id);
    if (!card || card.archived) return 'payment_method_unavailable';
  } else {
    return 'payment_method_unavailable'; // un crédito no es un medio de pago
  }

  if (fixed.payKind === 'debt_payment') {
    const target =
      cards.find((c) => c.id === fixed.debtTargetId) ??
      loans.find((l) => l.id === fixed.debtTargetId);
    if (!target || target.archived) return 'debt_target_unavailable';
  }
  return null;
}

/**
 * Deuda a la que abona un fijo de abono (tarjeta o crédito, por su `debtTargetId`); null si no es un
 * abono o la deuda no está. `autoPaySkipReason` ya descarta las deudas archivadas o inexistentes.
 */
export function autoPayDebtTarget(
  fixed: Pick<FixedObligationMonthly, 'payKind' | 'debtTargetId'>,
  { cards, loans }: AutoPayContext,
): EntityRef | null {
  if (fixed.payKind !== 'debt_payment' || !fixed.debtTargetId) return null;
  if (cards.some((c) => c.id === fixed.debtTargetId))
    return { kind: 'card', id: fixed.debtTargetId };
  if (loans.some((l) => l.id === fixed.debtTargetId))
    return { kind: 'loan', id: fixed.debtTargetId };
  return null;
}

const SKIP_REASON_TEXT: Record<AutoPaySkipReason, string> = {
  zero_amount: 'su monto es $0',
  payment_method_unavailable: 'su medio de pago está archivado o ya no existe',
  payment_method_foreign: 'su medio de pago es una cuenta en otra moneda',
  debt_payment_from_card: 'un abono sale de una cuenta y su medio de pago es una tarjeta',
  debt_target_unavailable: 'la deuda a la que abona está archivada o ya no existe',
};

/** Aviso para el dueño cuando uno o más fijos no se pudieron auto-pagar (D9). */
export function autoPaySkipMessage(skipped: AutoPaySkip[]): string {
  if (skipped.length === 1) {
    const [skip] = skipped;
    return `No se pagó solo «${skip!.name}»: ${SKIP_REASON_TEXT[skip!.reason]}. Págalo a mano en Mes.`;
  }
  const names = skipped.map((s) => s.name).join(', ');
  return `No se pagaron solos ${skipped.length} fijos (${names}): revísalos en Mes.`;
}
