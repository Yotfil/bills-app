// Efectos de cada transacción sobre los saldos (CLAUDE.md §4, §5.4-§5.6).
//
// PRINCIPIO (§2, §9.3): la fuente de verdad son los movimientos; los `cachedBalance` /
// `cachedDebt` son una caché derivada. Aquí se calcula, de forma pura, cuánto cambia cada
// entidad por una transacción. La capa de datos aplica estos deltas atómicamente.
//
// Convención de signos de los CACHÉS:
//   - cuenta.cachedBalance: sube con ingresos, baja con gastos/salidas.
//   - tarjeta.cachedDebt: sube al gastar con la tarjeta, baja al abonar (deuda, no saldo).
//   - crédito.cachedBalance: el saldo que falta por pagar; baja al abonar.
import { isForeignCardPayment } from './foreignCardLedger';
import { loanPrincipal } from './loanCost';
import type { TransactionDraft } from './types';
import type { LedgerDelta } from './LedgerDelta';
import type { BalanceSeeds } from './BalanceSeeds';
import type { RecomputedBalances } from './RecomputedBalances';

// Re-exportamos las interfaces para que los consumidores las sigan importando desde aquí.
export type { LedgerDelta } from './LedgerDelta';
export type { BalanceSeeds } from './BalanceSeeds';
export type { RecomputedBalances } from './RecomputedBalances';

function emptyDelta(): LedgerDelta {
  return { accounts: {}, cards: {}, loans: {} };
}

function add(map: Record<string, number>, id: string, amount: number): void {
  map[id] = (map[id] ?? 0) + amount;
}

/**
 * Calcula el efecto de UNA transacción sobre los saldos. No lee ni escribe nada: solo
 * traduce el tipo de movimiento a deltas (la "tabla de efectos" de §5.4 hecha código).
 */
export function transactionDelta(txn: TransactionDraft): LedgerDelta {
  const delta = emptyDelta();
  const { source, destination, amount } = txn;

  switch (txn.type) {
    case 'expense':
      // Gasto: baja la cuenta, o sube la deuda de la tarjeta (no toca cuentas). Un gasto con
      // tarjeta EN DIVISA no mueve la deuda COP (`cachedDebt`): su efecto va al pool en divisa
      // (`cachedForeignDebt`, vía foreignCardDelta). La tarjeta es mixta, no monomoneda.
      // Un gasto con origen en un CRÉDITO (D5) son intereses o seguros que atrapó un cuadre: suben lo
      // que se debe, igual que una compra sube la deuda de la tarjeta.
      if (source?.kind === 'account') add(delta.accounts, source.id, -amount);
      else if (source?.kind === 'card' && !txn.foreignAmount) add(delta.cards, source.id, +amount);
      else if (source?.kind === 'loan') add(delta.loans, source.id, +amount);
      break;

    case 'income':
      // Ingreso: sube la cuenta destino. Si llega a una TARJETA es una devolución o un cashback (D4):
      // baja su deuda en pesos (libera cupo) y no toca ninguna cuenta.
      if (destination?.kind === 'account') add(delta.accounts, destination.id, +amount);
      else if (destination?.kind === 'card') add(delta.cards, destination.id, -amount);
      break;

    case 'transfer':
      // Transferencia: baja origen por el monto de la pata de ORIGEN (`amount`) y sube destino por
      // el de la pata de DESTINO. En misma moneda ambos coinciden (neto cero); en cross-moneda el
      // destino usa su propio COP (`destinationAmount`).
      if (source?.kind === 'account') add(delta.accounts, source.id, -amount);
      if (destination?.kind === 'account')
        add(delta.accounts, destination.id, +(txn.destinationAmount ?? amount));
      break;

    case 'debt_payment':
      // Abono: baja la cuenta origen y baja la deuda/saldo de la tarjeta o crédito. Un abono a la
      // deuda EN DIVISA de una tarjeta (D3) no mueve la deuda COP (`cachedDebt`): baja el pool en
      // divisa (vía foreignCardDelta), igual que un gasto en divisa lo sube. La cuenta sí baja por
      // `amount`: son los pesos que salieron.
      // Un abono a un CRÉDITO (D1) baja el crédito solo por el capital: los intereses y el seguro de
      // la cuota (`financeCost`) salen de la cuenta pero no amortizan. Sin costo, todo es capital.
      if (source?.kind === 'account') add(delta.accounts, source.id, -amount);
      if (destination?.kind === 'card' && !isForeignCardPayment(txn))
        add(delta.cards, destination.id, -amount);
      else if (destination?.kind === 'loan') add(delta.loans, destination.id, -loanPrincipal(txn));
      break;

    case 'adjustment': {
      // Reconciliación (§5.7): ajusta el valor seguido de la entidad según la dirección.
      // 'increase' lo sube, 'decrease' lo baja — sea saldo de cuenta, deuda de tarjeta o saldo
      // de crédito (en los tres, "el valor real es X" se lleva al registrado con este ajuste).
      const signed = txn.adjustmentDirection === 'decrease' ? -amount : +amount;
      if (source?.kind === 'account') add(delta.accounts, source.id, signed);
      // Un ajuste de tarjeta EN DIVISA reconcilia el pool en divisa (cachedForeignDebt), no la
      // deuda COP: se maneja en foreignCardDelta, igual que el gasto en divisa.
      else if (source?.kind === 'card' && !txn.foreignAmount) add(delta.cards, source.id, signed);
      else if (source?.kind === 'loan') add(delta.loans, source.id, signed);
      break;
    }
  }

  return delta;
}

/** Delta inverso (para revertir una transacción al editarla o eliminarla, §9.3). */
export function invertDelta(delta: LedgerDelta): LedgerDelta {
  const negate = (map: Record<string, number>): Record<string, number> =>
    Object.fromEntries(Object.entries(map).map(([id, v]) => [id, -v]));
  return {
    accounts: negate(delta.accounts),
    cards: negate(delta.cards),
    loans: negate(delta.loans),
  };
}

/** El efecto de eliminar una transacción es el inverso de su efecto. */
export function revertTransaction(txn: TransactionDraft): LedgerDelta {
  return invertDelta(transactionDelta(txn));
}

/** El efecto de editar = revertir la vieja y aplicar la nueva (§9.3). */
export function editTransactionDelta(
  oldTxn: TransactionDraft,
  newTxn: TransactionDraft,
): LedgerDelta {
  return mergeDeltas(revertTransaction(oldTxn), transactionDelta(newTxn));
}

/** Suma varios deltas en uno solo. */
export function mergeDeltas(...deltas: LedgerDelta[]): LedgerDelta {
  const result = emptyDelta();
  for (const d of deltas) {
    for (const [id, v] of Object.entries(d.accounts)) add(result.accounts, id, v);
    for (const [id, v] of Object.entries(d.cards)) add(result.cards, id, v);
    for (const [id, v] of Object.entries(d.loans)) add(result.loans, id, v);
  }
  return result;
}

/**
 * Recálculo total (CLAUDE.md §9.3): reconstruye las cachés desde cero a partir de las
 * semillas del onboarding más todos los movimientos. Sirve para corregir si las cachés
 * llegan a divergir, y como prueba de consistencia.
 */
export function recomputeBalances(
  seeds: BalanceSeeds,
  transactions: TransactionDraft[],
): RecomputedBalances {
  const result: RecomputedBalances = {
    accounts: { ...seeds.accounts },
    cards: { ...seeds.cards },
    loans: { ...seeds.loans },
  };
  for (const txn of transactions) {
    const delta = transactionDelta(txn);
    for (const [id, v] of Object.entries(delta.accounts)) add(result.accounts, id, v);
    for (const [id, v] of Object.entries(delta.cards)) add(result.cards, id, v);
    for (const [id, v] of Object.entries(delta.loans)) add(result.loans, id, v);
  }
  return result;
}
