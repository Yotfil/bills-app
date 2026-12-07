// Ledger EN DIVISA de las tarjetas de crédito (tarjeta multimoneda, 2026-07-07). Una tarjeta puede
// cobrar en COP y en compras internacionales en cualquier divisa (USD, EUR…): mantiene un pool de
// deuda por moneda en `CreditCard.foreignDebts` (mapa moneda→monto, la fuente de verdad de cada
// pool). Este módulo calcula, de forma pura, cuánto mueve un movimiento el pool de SU moneda.
//
// El lado/signo se deriva del tipo (solo con `source.kind === 'card'` y monto en divisa):
//   expense    → +foreignAmount (la deuda en esa moneda SUBE al comprar)
//   adjustment → ±foreignAmount según adjustmentDirection (reconciliar la deuda en esa moneda, §5.7)
//   resto      → [] (el abono a deuda en divisa está fuera de alcance: se paga en COP a la TRM del día)
import { roundForeign } from './foreignLedger';
import type { TransactionDraft } from './types';

type ForeignCardTxn = Pick<
  TransactionDraft,
  'type' | 'source' | 'foreignCurrency' | 'foreignAmount' | 'adjustmentDirection'
>;

export interface ForeignCardDeltaEntry {
  cardId: string;
  currency: string; // moneda del pool afectado (clave en foreignDebts)
  amount: number; // en esa divisa; el signo ya indica el efecto sobre la deuda
}

/**
 * Deltas que un movimiento aplica a los pools de deuda en divisa (`foreignDebts`) de una tarjeta.
 * Devuelve [] si el movimiento no es en divisa, no lleva moneda o no sale de una tarjeta.
 */
export function foreignCardDelta(txn: ForeignCardTxn): ForeignCardDeltaEntry[] {
  if (!txn.foreignAmount || !txn.foreignCurrency) return [];
  if (txn.source?.kind !== 'card') return [];
  const currency = txn.foreignCurrency;
  switch (txn.type) {
    case 'expense':
      return [{ cardId: txn.source.id, currency, amount: txn.foreignAmount }];
    case 'adjustment':
      return [
        {
          cardId: txn.source.id,
          currency,
          amount: txn.adjustmentDirection === 'decrease' ? -txn.foreignAmount : txn.foreignAmount,
        },
      ];
    default:
      return [];
  }
}

/**
 * Recálculo total de los pools en divisa de las tarjetas (CLAUDE.md §9.3, Etapa 2 PR 6): por tarjeta y
 * moneda, la semilla + Σ de los deltas en esa moneda. Espejo de `recomputeBalances` para `foreignDebts`.
 * No cambia las semillas que recibe; los montos salen redondeados a centavos.
 */
export function recomputeForeignCardDebts(
  seeds: Record<string, Record<string, number>>,
  transactions: ForeignCardTxn[],
): Record<string, Record<string, number>> {
  const result: Record<string, Record<string, number>> = {};
  for (const [cardId, pools] of Object.entries(seeds)) result[cardId] = { ...pools };
  for (const txn of transactions) {
    for (const delta of foreignCardDelta(txn)) {
      const pools = (result[delta.cardId] ??= {});
      pools[delta.currency] = (pools[delta.currency] ?? 0) + delta.amount;
    }
  }
  for (const pools of Object.values(result)) {
    for (const [currency, amount] of Object.entries(pools)) pools[currency] = roundForeign(amount);
  }
  return result;
}
