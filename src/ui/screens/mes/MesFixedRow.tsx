import { Check } from 'lucide-react';
import { formatCop } from '../../../lib/currency';
import { formatMonthShort } from '../../../lib/date';
import { fixedDay, isAutoPay } from '../../../domain/mesFixeds';
import type { MesFixedRowProps } from './MesFixedRowProps';

// Un fijo en las listas de Mes (§8.3): su día (si tiene), nombre, medio de pago y monto. Toda la fila
// es un botón que abre la hoja con sus acciones (D21); la fila no trae botones propios.
export function MesFixedRow({ fixed, methodLabel, onOpen }: MesFixedRowProps) {
  const day = fixedDay(fixed);
  const paid = fixed.status === 'paid';
  // "· deuda": un abono a una tarjeta o a un crédito, que no cuenta como gasto (§5.4).
  const detail = [
    methodLabel,
    fixed.payKind === 'debt_payment' ? 'deuda' : null,
    isAutoPay(fixed) ? 'se cobra solo' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li>
      <button
        data-track="mes_fijo_abrir"
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 py-3 text-left"
      >
        {day !== null && (
          <span className="flex w-9 shrink-0 flex-col items-center rounded-lg bg-slate-100 py-1 leading-tight">
            <span className="text-sm font-bold text-slate-700">{day}</span>
            <span className="text-[10px] text-slate-400">{formatMonthShort(fixed.month)}</span>
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-slate-800">{fixed.name}</span>
          <span className="block truncate text-xs text-slate-400">{detail}</span>
        </span>
        {/* Si se pagó con un monto distinto al presupuestado, se muestra el real (§5.3). */}
        <span className="shrink-0 text-sm font-semibold text-slate-700">
          {formatCop(paid ? (fixed.paidAmount ?? fixed.budgetedAmount) : fixed.budgetedAmount)}
        </span>
        {paid && <Check aria-label="Pagado" className="h-4 w-4 shrink-0 text-emerald-600" />}
      </button>
    </li>
  );
}
