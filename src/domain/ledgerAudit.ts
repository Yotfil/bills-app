// Diagnóstico de los pagos de fijos (Etapa 2, PR 6). Acompaña a "Recalcular": además de reconstruir
// los saldos, se listan las inconsistencias entre fijos y movimientos que el recálculo NO corrige (un
// pago repetido mueve los saldos de verdad: la suma de movimientos lo incluye). Solo lista; el dueño
// decide qué borrar, desde Registro o Fijos.
//
// Qué se busca:
//   - Pago repetido: dos o más movimientos con el mismo `fixedMonthlyId`.
//   - Pago suelto: un movimiento con `fixedMonthlyId` cuyo fijo no existe o no apunta a él
//     (`transactionId`). Un movimiento enlazado con "Ya lo anoté" (`fixedLinkedByOwner`) es legítimo
//     mientras su fijo lo reconozca, como cualquier otro.
//   - Pago perdido: un fijo pagado cuyo `transactionId` apunta a un movimiento que ya no existe. Los
//     fijos que la versión anterior daba por pagados sin movimiento (`transactionId` null) no cuentan.
//   - Fijo repetido: dos o más fijos con el mismo `templateId` en el mismo `month`.
import type { AuditFixed } from './AuditFixed';
import type { AuditPayment } from './AuditPayment';
import type { FixedPaymentAudit } from './FixedPaymentAudit';
import type { FixedObligationMonthly, Transaction } from './types';

export type { AuditFixed } from './AuditFixed';
export type { AuditPayment } from './AuditPayment';
export type { DuplicatePayment } from './DuplicatePayment';
export type { FixedPaymentAudit } from './FixedPaymentAudit';
export type { MissingPayment } from './MissingPayment';
export type { OrphanPayment, OrphanReason } from './OrphanPayment';
export type { RepeatedFixed } from './RepeatedFixed';

function toAuditFixed(fixed: FixedObligationMonthly): AuditFixed {
  return { id: fixed.id, name: fixed.name, month: fixed.month, status: fixed.status };
}

function toAuditPayment(txn: Transaction, fixed: FixedObligationMonthly | undefined): AuditPayment {
  return {
    id: txn.id,
    concept: txn.concept,
    date: txn.date,
    amount: txn.amount,
    linkedToFixed: fixed?.transactionId === txn.id,
    linkedByOwner: txn.fixedLinkedByOwner === true,
  };
}

/** Agrupa una lista por clave, conservando el orden de llegada. */
function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** Lista las inconsistencias entre los fijos (de todos los meses) y los movimientos que dicen pagarlos. */
export function auditFixedPayments(
  transactions: Transaction[],
  fixeds: FixedObligationMonthly[],
): FixedPaymentAudit {
  const fixedById = new Map(fixeds.map((f) => [f.id, f]));
  const transactionIds = new Set(transactions.map((t) => t.id));
  const audit: FixedPaymentAudit = {
    duplicatePayments: [],
    orphanPayments: [],
    missingPayments: [],
    repeatedFixeds: [],
  };

  const payments = transactions.filter((t) => t.fixedMonthlyId);
  for (const [fixedMonthlyId, group] of groupBy(payments, (t) => t.fixedMonthlyId ?? '')) {
    const fixed = fixedById.get(fixedMonthlyId);
    const [only] = group;
    if (group.length > 1) {
      audit.duplicatePayments.push({
        fixedMonthlyId,
        fixed: fixed ? toAuditFixed(fixed) : null,
        payments: group.map((t) => toAuditPayment(t, fixed)),
      });
    } else if (only && fixed?.transactionId !== only.id) {
      audit.orphanPayments.push({
        payment: toAuditPayment(only, fixed),
        fixedMonthlyId,
        fixed: fixed ? toAuditFixed(fixed) : null,
        reason: fixed ? 'fixed_points_elsewhere' : 'fixed_missing',
      });
    }
  }

  for (const fixed of fixeds) {
    if (
      fixed.status === 'paid' &&
      fixed.transactionId &&
      !transactionIds.has(fixed.transactionId)
    ) {
      audit.missingPayments.push({
        fixed: toAuditFixed(fixed),
        transactionId: fixed.transactionId,
      });
    }
  }

  for (const group of groupBy(fixeds, (f) => `${f.month}|${f.templateId}`).values()) {
    const [first] = group;
    if (first && group.length > 1) {
      audit.repeatedFixeds.push({
        month: first.month,
        templateId: first.templateId,
        fixeds: group.map(toAuditFixed),
      });
    }
  }

  return audit;
}
