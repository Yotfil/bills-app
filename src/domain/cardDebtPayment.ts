// Abono a la deuda en divisa de una tarjeta (Etapa 2, PR 7, D3). Lógica PURA.
//
// Una tarjeta lleva una deuda en pesos (`cachedDebt`) y una por cada divisa en que se compró
// (`foreignDebts`). Al abonar, el dueño elige a cuál: en pesos, como siempre, o a la de una divisa,
// escribiendo los US$ abonados (del extracto) además de los pesos que salieron de la cuenta.
import { cardForeignDebtEntries } from './foreignBalance';
import type { CreditCard } from './types';

/**
 * Divisas a cuya deuda se puede abonar en esta tarjeta, además de los pesos: las que tienen deuda
 * (≠ 0). Al editar un abono en divisa, su moneda (`recorded`) se ofrece aunque esa deuda ya esté en
 * cero: si no, el abono no se podría corregir. Vacío = el abono solo puede ser en pesos.
 */
export function cardPaymentCurrencies(
  card: Pick<CreditCard, 'foreignDebts'> | null,
  recorded: string | null = null,
): string[] {
  if (!card) return [];
  const currencies = cardForeignDebtEntries(card).map((entry) => entry.currency);
  if (recorded && !currencies.includes(recorded)) currencies.push(recorded);
  return currencies.sort((a, b) => a.localeCompare(b));
}
