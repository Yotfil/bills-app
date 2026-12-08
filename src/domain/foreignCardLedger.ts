// Ledger EN DIVISA de las tarjetas de crédito (tarjeta multimoneda, 2026-07-07). Una tarjeta puede
// cobrar en COP y en compras internacionales en cualquier divisa (USD, EUR…): mantiene un pool de
// deuda por moneda en `CreditCard.foreignDebts` (mapa moneda→monto, la fuente de verdad de cada
// pool). Este módulo calcula, de forma pura, cuánto mueve un movimiento el pool de SU moneda.
//
// El lado/signo se deriva del tipo:
//   expense      → +foreignAmount a la tarjeta ORIGEN (la deuda en esa moneda SUBE al comprar)
//   adjustment   → ±foreignAmount a la tarjeta ORIGEN según adjustmentDirection (reconciliar, §5.7)
//   debt_payment → −destinationForeignAmount a la tarjeta DESTINO (Etapa 2, PR 7, D3): el abono a la
//                  deuda en esa moneda. Los pesos que salieron de la cuenta van en `amount` (ledger COP);
//                  lo abonado en la divisa (del extracto) es la pata de DESTINO, como en una
//                  transferencia entre monedas. `foreignCurrency/foreignAmount` describen la pata de
//                  ORIGEN, que en un abono es siempre una cuenta en pesos (§5.1).
//   resto        → []
import { roundForeign } from './foreignLedger';
import type { TransactionDraft } from './types';

/**
 * Lo que lee el ledger en divisa de un movimiento. `destination` es obligatorio aunque solo lo use el
 * abono (D3): un objeto recortado, sin destino, compilaría igual y el abono en divisa no movería (ni
 * revertiría) su deuda.
 */
export type ForeignCardTxn = Pick<
  TransactionDraft,
  | 'type'
  | 'source'
  | 'destination'
  | 'foreignCurrency'
  | 'foreignAmount'
  | 'adjustmentDirection'
  | 'destinationForeignCurrency'
  | 'destinationForeignAmount'
>;

/**
 * ¿Es un abono a la deuda EN DIVISA de una tarjeta (D3)? Lo es con monto y moneda del destino y una
 * tarjeta como destino. Es la ÚNICA condición: la usan este ledger (baja el pool de la divisa) y el de
 * pesos (`transactionDelta`, que entonces no toca `cachedDebt`), para que un abono mueva siempre una
 * sola de las dos deudas.
 */
export function isForeignCardPayment(
  txn: Pick<
    TransactionDraft,
    'type' | 'destination' | 'destinationForeignCurrency' | 'destinationForeignAmount'
  >,
): boolean {
  return (
    txn.type === 'debt_payment' &&
    txn.destination?.kind === 'card' &&
    !!txn.destinationForeignAmount &&
    !!txn.destinationForeignCurrency
  );
}

export interface ForeignCardDeltaEntry {
  cardId: string;
  currency: string; // moneda del pool afectado (clave en foreignDebts)
  amount: number; // en esa divisa; el signo ya indica el efecto sobre la deuda
}

/**
 * Deltas que un movimiento aplica a los pools de deuda en divisa (`foreignDebts`) de una tarjeta.
 * Devuelve [] si el movimiento no es en divisa, no lleva moneda o no toca una tarjeta.
 */
export function foreignCardDelta(txn: ForeignCardTxn): ForeignCardDeltaEntry[] {
  if (txn.type === 'debt_payment') return foreignCardPaymentDelta(txn);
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

/** Abono a la deuda en divisa de una tarjeta (D3): baja el pool de su moneda en la tarjeta destino. */
function foreignCardPaymentDelta(txn: ForeignCardTxn): ForeignCardDeltaEntry[] {
  const { destination, destinationForeignCurrency: currency } = txn;
  const amount = txn.destinationForeignAmount;
  // Las tres comprobaciones del final ya las hace el predicado: solo le dan los tipos al compilador.
  if (!isForeignCardPayment(txn) || !destination || !currency || !amount) return [];
  return [{ cardId: destination.id, currency, amount: -amount }];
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
