import { MoneyInput } from './MoneyInput';
import { formatCop } from '../../lib/currency';
import { loanPrincipal } from '../../domain/loanCost';
import type { LoanCostFieldProps } from './LoanCostFieldProps';

// Intereses y seguro de un abono a un crédito (Etapa 2, PR 9, D1): la parte de la cuota que sale de la
// cuenta pero no baja el saldo del crédito. Quien lo muestra lo prellena (o no) y el dueño lo corrige
// con el extracto. Debajo, cuánto baja el crédito con lo escrito (el capital, nunca negativo).
export function LoanCostField({ value, onChange, amount }: LoanCostFieldProps) {
  const principal = loanPrincipal({ amount, financeCost: Math.round(Number(value) || 0) });
  return (
    <label data-field="finance_cost" className="flex flex-col gap-1">
      <span className="text-xs text-slate-400">Intereses y seguro (COP)</span>
      <MoneyInput
        placeholder="Sin intereses"
        value={value}
        onChange={onChange}
        className="rounded-xl border border-slate-300 px-4 py-3 outline-none focus:border-slate-500"
      />
      <span className="text-xs text-slate-400">
        Salen de la cuenta pero no bajan el saldo. Baja el crédito: {formatCop(principal)}
      </span>
    </label>
  );
}
