import { formatCop } from '../../../lib/currency';
import { formatDayLabel, formatMonthLabel } from '../../../lib/date';
import { AuditPaymentLine } from './AuditPaymentLine';
import { auditIssueCount } from './recalculateView';
import type { FixedAuditListProps } from './FixedAuditListProps';

// Diagnóstico de los pagos de fijos (Etapa 2, PR 6). Recalcular no los toca: solo los muestra para que
// el dueño decida qué borrar desde Registro o Fijos.
export function FixedAuditList({ audit }: FixedAuditListProps) {
  if (auditIssueCount(audit) === 0) return null;
  return (
    <section className="mt-5">
      <h3 className="font-medium text-slate-800">Pagos de fijos para revisar</h3>
      <p className="mt-1 text-xs text-slate-400">
        Recalcular no los cambia. Si sobra alguno, bórralo desde Registro o Fijos.
      </p>
      <ul className="mt-3 flex flex-col gap-3">
        {audit.duplicatePayments.map((dup) => (
          <li key={`dup-${dup.fixedMonthlyId}`} className="rounded-xl bg-slate-50 p-3">
            <p className="text-sm text-slate-800">
              {dup.fixed
                ? `${dup.fixed.name} (${formatMonthLabel(dup.fixed.month)}) se pagó ${dup.payments.length} veces:`
                : `Un fijo que ya no existe se pagó ${dup.payments.length} veces:`}
            </p>
            <ul className="mt-1 flex flex-col gap-0.5">
              {dup.payments.map((payment) => (
                <AuditPaymentLine key={payment.id} payment={payment} />
              ))}
            </ul>
          </li>
        ))}
        {audit.orphanPayments.map((orphan) => (
          <li key={`orphan-${orphan.payment.id}`} className="rounded-xl bg-slate-50 p-3 text-sm">
            <p className="text-slate-800">
              {orphan.payment.concept} · {formatDayLabel(orphan.payment.date)} ·{' '}
              {formatCop(orphan.payment.amount)}
              {orphan.payment.linkedByOwner && (
                <span className="text-slate-400"> (lo anotaste tú)</span>
              )}
            </p>
            <p className="mt-0.5 text-slate-500">
              {orphan.fixed
                ? `Dice pagar ${orphan.fixed.name} (${formatMonthLabel(orphan.fixed.month)}), pero ese fijo no lo reconoce.`
                : 'Dice pagar un fijo que ya no existe.'}
            </p>
          </li>
        ))}
        {audit.missingPayments.map((missing) => (
          <li key={`missing-${missing.fixed.id}`} className="rounded-xl bg-slate-50 p-3 text-sm">
            <p className="text-slate-800">
              {missing.fixed.name} ({formatMonthLabel(missing.fixed.month)}) figura pagado, pero su
              movimiento ya no existe.
            </p>
          </li>
        ))}
        {audit.repeatedFixeds.map((repeated) => (
          <li
            key={`repeated-${repeated.month}-${repeated.templateId}`}
            className="rounded-xl bg-slate-50 p-3 text-sm"
          >
            <p className="text-slate-800">
              {repeated.fixeds[0]?.name ?? 'Un fijo'} aparece {repeated.fixeds.length} veces en{' '}
              {formatMonthLabel(repeated.month)}.
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
