import { useState } from 'react';
import { suggestedFinanceCost } from '../../domain/loanCost';
import type { Loan } from '../../domain/types';

/**
 * Intereses y seguro de un abono a un crédito al pagar la cuota (Etapa 2, PR 9, D1). Siguen al cálculo
 * del dominio (saldo × tasa / 12 + seguro, sin pasar del abono) hasta que el dueño toca el campo; desde
 * ahí manda lo que escribió (el extracto). Sin crédito (p.ej. la deuda es una tarjeta), no hay costo.
 * - `text`/`setText`: el valor del campo (dígitos crudos, como `MoneyInput`).
 * - `financeCost`: el costo a guardar en pesos (0 = todo el abono es capital).
 */
export function useLoanCostPrefill(
  loan: Pick<Loan, 'cachedBalance' | 'annualRate' | 'monthlyInsurance'> | null | undefined,
  amount: number,
) {
  const [typed, setText] = useState<string | null>(null);
  const suggested = loan ? suggestedFinanceCost(loan, amount) : 0;
  const text = typed ?? (suggested > 0 ? String(suggested) : '');
  const financeCost = loan ? Math.round(Number(text) || 0) : 0;
  return { text, setText, financeCost };
}
