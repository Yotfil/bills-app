import { formatCop, formatForeignAmount } from '../../lib/currency';
import { formatDayLabel, formatMonthLabel, formatTime, monthKey } from '../../lib/date';
import { CARD_REFUND_CONCEPT, isCardRefund } from '../../domain/cardRefund';
import type { TransactionType } from '../../domain/types';
import type { TransactionRowProps } from './TransactionRowProps';

// Color del monto según el tipo (§8.2): gasto baja (rojo), ingreso entra (verde), el resto
// es movimiento neutro.
const AMOUNT_CLASS: Record<TransactionType, string> = {
  expense: 'text-red-600',
  income: 'text-emerald-600',
  transfer: 'text-slate-500',
  debt_payment: 'text-slate-500',
  adjustment: 'text-slate-500',
};

const SIGN: Record<TransactionType, string> = {
  expense: '−',
  income: '+',
  transfer: '',
  debt_payment: '−',
  adjustment: '',
};

// Etiqueta del tipo de movimiento, para mostrarla junto al medio de pago en cada card (§8.2).
const TYPE_LABEL: Record<TransactionType, string> = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  debt_payment: 'Abono',
  adjustment: 'Ajuste',
};

// Un movimiento en una lista (§8.2): ícono de categoría, concepto, tipo y medio, monto con color por
// tipo y hora. Es la misma fila en el Registro, en los movimientos de una cuenta y en Anotar.
export function TransactionRow({
  txn,
  category,
  methodName,
  showDay = false,
  onSelect,
}: TransactionRowProps) {
  const time = formatTime(txn.createdAt);
  // Si el movimiento pertenece a un mes distinto al de su fecha (p.ej. un fijo pagado por
  // adelantado), se muestra ese mes en un chip junto al nombre para saber a cuál aplica.
  const periodLabel =
    txn.periodMonth && txn.periodMonth !== monthKey(txn.date)
      ? formatMonthLabel(txn.periodMonth)
      : null;
  // Un ingreso que llega a una tarjeta es una devolución o un cashback (D4): bajó su deuda.
  const typeLabel = isCardRefund(txn) ? CARD_REFUND_CONCEPT : TYPE_LABEL[txn.type];
  const subtitle = [showDay ? formatDayLabel(txn.date) : null, typeLabel, methodName]
    .filter(Boolean)
    .join(' · ');

  return (
    <li>
      <button
        data-track="movimiento_abrir"
        type="button"
        onClick={() => onSelect(txn)}
        className="flex w-full items-center gap-3 border-b border-slate-100 px-3 py-3 text-left last:border-0"
      >
        <span className="text-xl">{category?.icon ?? '↔️'}</span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate font-medium text-slate-800">
              {txn.concept}
              {txn.tags.includes('hormiga') && ' 🐜'}
            </span>
            {periodLabel && (
              <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 capitalize">
                {periodLabel}
              </span>
            )}
          </span>
          <span className="block truncate text-xs text-slate-400">{subtitle}</span>
        </span>
        <span className="flex flex-col items-end">
          <span className={`font-semibold ${AMOUNT_CLASS[txn.type]}`}>
            {SIGN[txn.type]}
            {formatCop(txn.amount)}
          </span>
          {/* Movimiento en divisa: el COP es la conversión; el monto original va con
              su signo (en un ajuste, el de la dirección de la reconciliación). En una
              transferencia cross-moneda, la pata de origen sale (−) y la de destino
              entra (+), cada una en su propia moneda. En un abono a la deuda en divisa
              de una tarjeta (D3), los pesos salieron de la cuenta y la divisa es lo
              abonado: va con el signo del abono (−). */}
          {txn.foreignAmount != null && txn.foreignCurrency && (
            <span className="text-[11px] text-slate-400">
              {txn.type === 'transfer'
                ? txn.destinationAmount != null
                  ? '−' // pata de origen de una transferencia cross-moneda (sale)
                  : '' // transferencia misma-moneda: neutro (como antes)
                : txn.type === 'adjustment'
                  ? txn.adjustmentDirection === 'decrease'
                    ? '−'
                    : '+'
                  : SIGN[txn.type]}
              {formatForeignAmount(txn.foreignAmount)} {txn.foreignCurrency}
            </span>
          )}
          {txn.destinationForeignAmount != null && txn.destinationForeignCurrency && (
            <span className="text-[11px] text-slate-400">
              {txn.type === 'debt_payment' ? SIGN.debt_payment : '+'}
              {formatForeignAmount(txn.destinationForeignAmount)} {txn.destinationForeignCurrency}
            </span>
          )}
          {time && <span className="text-xs text-slate-400">{time}</span>}
        </span>
      </button>
    </li>
  );
}
