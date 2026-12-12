import { formatMonthLabel, formatMonthName } from '../../../lib/date';
import type { PastUnpaidNoticeProps } from './PastUnpaidNoticeProps';

// Aviso de los fijos que quedaron sin pagar en meses pasados (D16). No descuentan del disponible real
// (un fijo olvidado no castiga el número), así que el aviso es lo que pide resolverlos: pagarlos,
// enlazarlos con "Ya lo anoté" o marcarlos "no aplica". Un botón por mes lleva a ese mes.
export function PastUnpaidNotice({ months, currentMonth, onOpenMonth }: PastUnpaidNoticeProps) {
  if (months.length === 0) return null;

  // "noviembre" si es de este año; "diciembre de 2026" si es de otro, para no confundirlos.
  const monthName = (month: string) =>
    month.slice(0, 4) === currentMonth.slice(0, 4)
      ? formatMonthName(month)
      : formatMonthLabel(month);

  const total = months.reduce((sum, m) => sum + m.count, 0);
  const where = months.length === 1 ? monthName(months[0]!.month) : 'meses anteriores';
  const title =
    total === 1
      ? `Te quedó 1 fijo sin pagar de ${where}.`
      : `Te quedaron ${total} fijos sin pagar de ${where}.`;

  return (
    <section
      aria-label="Fijos sin pagar de meses anteriores"
      className="rounded-xl border border-amber-200 bg-amber-50 p-3"
    >
      <p className="text-sm font-medium text-amber-800">{title}</p>
      <p className="mt-0.5 text-xs text-amber-700">
        No descuentan de tu disponible. Págalos, márcalos "Ya lo anoté" o "Este mes no aplica".
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {months.map((m) => (
          <button
            data-track="mes_meses_anteriores"
            key={m.month}
            type="button"
            onClick={() => onOpenMonth(m.month)}
            className="rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-200"
          >
            Ver {monthName(m.month)} ({m.count})
          </button>
        ))}
      </div>
    </section>
  );
}
