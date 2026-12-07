import { SelectField } from '../components/SelectField';
import { DecimalInput } from '../components/DecimalInput';
import { formatCop, parseDecimal } from '../../lib/currency';
import type { CardDebtPaymentFieldsProps } from './CardDebtPaymentFieldsProps';

// Abono a una tarjeta con deuda en divisa (Etapa 2, PR 7, D3): el dueño elige a qué deuda abona. A la
// de una divisa escribe los US$ del extracto; el monto de arriba son los pesos que salieron de la
// cuenta. La tasa la pone el banco, no la del día: solo se muestra la que resulta, como referencia.
export function CardDebtPaymentFields({
  currencies,
  currency,
  onCurrencyChange,
  foreignText,
  onForeignTextChange,
  pesosAmount,
}: CardDebtPaymentFieldsProps) {
  const paid = currency ? parseDecimal(foreignText) : null;
  const impliedRate = paid && paid > 0 && pesosAmount > 0 ? Math.round(pesosAmount / paid) : null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
      <div data-field="debt_currency" className="contents">
        <SelectField
          label="¿A qué deuda abonas?"
          value={currency}
          onChange={onCurrencyChange}
          options={currencies.map((code) => ({ value: code, label: `A la deuda en ${code}` }))}
          placeholder="A la deuda en pesos"
        />
      </div>
      {currency && (
        <>
          <label data-field="debt_foreign_amount" className="flex flex-col gap-1">
            <span className="text-xs text-slate-400">Abonas a la deuda ({currency})</span>
            <DecimalInput
              placeholder="0"
              value={foreignText}
              onChange={onForeignTextChange}
              className="rounded-xl border border-slate-300 px-3 py-2.5 text-lg font-semibold outline-none focus:border-slate-500"
            />
          </label>
          <p className="text-xs text-slate-500">
            Escribe los {currency} del extracto. El monto de arriba son los pesos que salieron de la
            cuenta.
          </p>
          {impliedRate !== null && (
            <p className="text-xs text-slate-400">
              ≈ {formatCop(impliedRate)} por {currency}
            </p>
          )}
        </>
      )}
    </div>
  );
}
