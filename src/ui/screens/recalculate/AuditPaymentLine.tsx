import { formatCop } from '../../../lib/currency';
import { formatDayLabel } from '../../../lib/date';
import type { AuditPaymentLineProps } from './AuditPaymentLineProps';

// Un movimiento del diagnóstico de fijos: concepto, día y monto, para encontrarlo en Registro.
export function AuditPaymentLine({ payment }: AuditPaymentLineProps) {
  return (
    <li className="text-sm text-slate-600">
      {payment.concept} · {formatDayLabel(payment.date)} · {formatCop(payment.amount)}
      {payment.linkedToFixed && <span className="text-slate-400"> (el que reconoce el fijo)</span>}
      {payment.linkedByOwner && <span className="text-slate-400"> (lo anotaste tú)</span>}
    </li>
  );
}
