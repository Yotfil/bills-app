// Textos y formatos de la vista previa de "Recalcular saldos" (Etapa 2, PR 6). Helpers puros de la UI.
import { formatCop, formatForeignAmount } from '../../../lib/currency';
import { formatMonthLabel } from '../../../lib/date';
import type { BalanceChange } from '../../../domain/recalculation';
import type { FixedPaymentAudit, OrphanPayment } from '../../../domain/ledgerAudit';

/** Qué número cambia, en palabras del dueño: "Saldo", "Deuda en USD"… */
export function balanceChangeLabel(change: BalanceChange): string {
  if (change.measure === 'cop_reference') return 'Saldo en pesos (referencia sin conexión)';
  if (change.entity.kind === 'loan') return 'Saldo por pagar';
  const base = change.measure === 'debt' ? 'Deuda' : 'Saldo';
  return change.currency ? `${base} en ${change.currency}` : base;
}

/** Un monto en pesos ("$ 1.650.000") o en divisa ("100,5 USD"). */
export function formatLedgerAmount(amount: number, currency: string | null): string {
  return currency ? `${formatForeignAmount(amount)} ${currency}` : formatCop(amount);
}

/** La diferencia con signo: "+$ 50.000" o "−12,5 USD". */
export function formatLedgerDifference(change: BalanceChange): string {
  const diff = change.correct - change.current;
  const sign = diff < 0 ? '−' : '+';
  return `${sign}${formatLedgerAmount(Math.abs(diff), change.currency)}`;
}

/** "1 saldo" / "3 saldos". */
export function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Cuántas cosas lista el diagnóstico de pagos de fijos. */
export function auditIssueCount(audit: FixedPaymentAudit): number {
  return (
    audit.duplicatePayments.length +
    audit.orphanPayments.length +
    audit.missingPayments.length +
    audit.repeatedFixeds.length
  );
}

/** Por qué un pago de un fijo quedó suelto, en palabras del dueño. */
export function orphanText(orphan: OrphanPayment): string {
  if (!orphan.fixed) return 'Dice pagar un fijo que ya no existe.';
  const fixed = `${orphan.fixed.name} (${formatMonthLabel(orphan.fixed.month)})`;
  if (orphan.reason === 'fixed_not_paid')
    return `Pagó ${fixed}, pero ese fijo figura sin pagar. Si lo pagas otra vez, quedará repetido.`;
  return `Dice pagar ${fixed}, pero ese fijo no lo reconoce.`;
}
