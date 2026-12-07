// Plan de "Recalcular saldos" (CLAUDE.md §9.3; Etapa 2, PR 6). Función pura: compara cada caché con lo
// que dicen los movimientos y arma (1) la vista previa que ve el dueño y (2) lo que se escribiría si la
// confirma. No lee ni escribe nada.
//
// Cada caché se reconstruye como semilla + Σ deltas de todos los movimientos:
//   - cuentas: `cachedBalance` desde `initialBalance` y, si son en divisa, `foreignAmount` desde
//     `initialForeignAmount`;
//   - tarjetas: `cachedDebt` desde `initialDebt` y cada pool de `foreignDebts` desde `initialForeignDebts`;
//   - créditos: `cachedBalance` desde `seedBalance`.
// Las entidades creadas antes de guardar una semilla no la traen. Entonces se DEDUCE asumiendo que la
// caché actual es correcta (semilla = caché − Σ deltas) y se guarda: ese primer recálculo no corrige
// esa caché, pero desde ahí los siguientes sí pueden detectar un desfase.
import { recomputeBalances } from './ledger';
import { recomputeForeignAccounts, roundForeign } from './foreignLedger';
import { recomputeForeignCardDebts } from './foreignCardLedger';
import type { LedgerState, LedgerValue } from './LedgerPatch';
import type { RecalculationInput } from './RecalculationInput';
import type { RecalculationPlan } from './RecalculationPlan';
import type { MovementSums } from './MovementSums';
import type { Account, CreditCard, EntityRef, Loan } from './types';

export type { BalanceChange, BalanceMeasure } from './BalanceChange';
export type { LedgerPatch, LedgerState, LedgerValue } from './LedgerPatch';
export type { RecalculationInput } from './RecalculationInput';
export type { RecalculationPlan } from './RecalculationPlan';

/** Estado de saldos de una cuenta: sus cachés y semillas (ausente = null). */
export function accountLedgerState(account: Account): LedgerState {
  return {
    cachedBalance: account.cachedBalance,
    initialBalance: account.initialBalance,
    foreignAmount: account.foreignAmount ?? null,
    initialForeignAmount: account.initialForeignAmount ?? null,
  };
}

/** Estado de saldos de una tarjeta: deuda en pesos, pools en divisa y sus semillas (ausente = null). */
export function cardLedgerState(card: CreditCard): LedgerState {
  return {
    cachedDebt: card.cachedDebt,
    initialDebt: card.initialDebt ?? null,
    foreignDebts: card.foreignDebts ?? {},
    initialForeignDebts: card.initialForeignDebts ?? null,
  };
}

/** Estado de saldos de un crédito: su saldo y su semilla (ausente = null). */
export function loanLedgerState(loan: Loan): LedgerState {
  return {
    cachedBalance: loan.cachedBalance,
    seedBalance: loan.seedBalance ?? null,
  };
}

function sameValue(a: LedgerValue | undefined, b: LedgerValue | undefined): boolean {
  if (a === null || b === null || a === undefined || b === undefined)
    return (a ?? null) === (b ?? null);
  if (typeof a === 'number' || typeof b === 'number') return a === b;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => a[key] === b[key]);
}

/**
 * ¿Dos estados de saldos son iguales? Al aplicar, el estado que se relee del servidor se compara con el
 * de la vista previa: si una caché se movió entre medias (un movimiento nuevo, otro dispositivo), lo
 * calculado ya no vale.
 */
export function sameLedgerState(a: LedgerState, b: LedgerState): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((key) => sameValue(a[key], b[key]));
}

/** Los campos que son semilla (punto de partida), no caché. */
const SEED_FIELDS = ['initialForeignAmount', 'initialDebt', 'initialForeignDebts', 'seedBalance'];

/** Agrega lo que se escribiría en una entidad, si hay algo. */
function addPatch(
  plan: RecalculationPlan,
  entity: EntityRef,
  fields: LedgerState,
  before: LedgerState,
): void {
  if (Object.keys(fields).length === 0) return;
  plan.patches.push({ entity, fields, before });
  // Se cuenta la entidad una vez, aunque le falten dos semillas (una tarjeta: pesos y divisa).
  if (SEED_FIELDS.some((field) => field in fields)) plan.seedBackfills += 1;
}

/** Montos en divisa: iguales si coinciden al centavo (ignora el ruido de punto flotante). */
function sameForeign(a: number, b: number): boolean {
  return roundForeign(a) === roundForeign(b);
}

/** Cuenta: saldo en pesos y, si es en divisa, su monto en esa moneda. */
function planAccount(plan: RecalculationPlan, account: Account, sums: MovementSums): void {
  const entity: EntityRef = { kind: 'account', id: account.id };
  const fields: LedgerState = {};

  const correct = account.initialBalance + (sums.cop.accounts[account.id] ?? 0);
  if (correct !== account.cachedBalance) {
    fields.cachedBalance = correct;
    plan.changes.push({
      entity,
      name: account.name,
      // En una cuenta en divisa los pesos son solo la referencia sin conexión (§5.1).
      measure: account.foreignCurrency ? 'cop_reference' : 'balance',
      currency: null,
      current: account.cachedBalance,
      correct,
    });
  }

  // Solo las cuentas en divisa llevan monto en divisa: en una cuenta en pesos se ignora lo que dejaron
  // movimientos viejos en divisa (desde la Etapa 2, PR 2, ya no se pueden anotar).
  if (account.foreignCurrency) {
    const current = account.foreignAmount ?? 0;
    const sum = sums.foreignAccounts[account.id] ?? 0;
    if (account.initialForeignAmount == null) {
      fields.initialForeignAmount = roundForeign(current - sum);
    } else {
      const correctForeign = roundForeign(account.initialForeignAmount + sum);
      if (!sameForeign(correctForeign, current)) {
        fields.foreignAmount = correctForeign;
        plan.changes.push({
          entity,
          name: account.name,
          measure: 'balance',
          currency: account.foreignCurrency,
          current,
          correct: correctForeign,
        });
      }
    }
  }

  addPatch(plan, entity, fields, accountLedgerState(account));
}

/** Tarjeta, deuda en pesos. */
function planCardCop(
  plan: RecalculationPlan,
  card: CreditCard,
  sum: number,
  fields: LedgerState,
): void {
  const persistedSeed = card.initialDebt;
  if (persistedSeed == null) {
    fields.initialDebt = card.cachedDebt - sum;
    return;
  }
  const correct = persistedSeed + sum;
  if (correct === card.cachedDebt) return;
  fields.cachedDebt = correct;
  plan.changes.push({
    entity: { kind: 'card', id: card.id },
    name: card.name,
    measure: 'debt',
    currency: null,
    current: card.cachedDebt,
    correct,
  });
}

/** Tarjeta, un pool de deuda por cada divisa en que cobró. */
function planCardForeign(
  plan: RecalculationPlan,
  card: CreditCard,
  poolSums: Record<string, number>,
  fields: LedgerState,
): void {
  const currentPools = card.foreignDebts ?? {};
  const seeds = card.initialForeignDebts;
  const currencies = new Set([
    ...Object.keys(currentPools),
    ...Object.keys(poolSums),
    ...Object.keys(seeds ?? {}),
  ]);

  if (seeds == null) {
    const deduced: Record<string, number> = {};
    for (const currency of currencies) {
      const seed = roundForeign((currentPools[currency] ?? 0) - (poolSums[currency] ?? 0));
      if (seed !== 0) deduced[currency] = seed; // sin deuda de partida en esa moneda: no se guarda
    }
    fields.initialForeignDebts = deduced;
    return;
  }

  const correctedPools: Record<string, number> = { ...currentPools };
  let poolsChanged = false;
  for (const currency of currencies) {
    const current = currentPools[currency] ?? 0;
    const correct = roundForeign((seeds[currency] ?? 0) + (poolSums[currency] ?? 0));
    if (sameForeign(correct, current)) continue;
    correctedPools[currency] = correct;
    poolsChanged = true;
    plan.changes.push({
      entity: { kind: 'card', id: card.id },
      name: card.name,
      measure: 'debt',
      currency,
      current,
      correct,
    });
  }
  if (poolsChanged) fields.foreignDebts = correctedPools;
}

function planCard(plan: RecalculationPlan, card: CreditCard, sums: MovementSums): void {
  const fields: LedgerState = {};
  planCardCop(plan, card, sums.cop.cards[card.id] ?? 0, fields);
  planCardForeign(plan, card, sums.foreignCards[card.id] ?? {}, fields);
  addPatch(plan, { kind: 'card', id: card.id }, fields, cardLedgerState(card));
}

/** Crédito: el saldo que falta por pagar. */
function planLoan(plan: RecalculationPlan, loan: Loan, sums: MovementSums): void {
  const entity: EntityRef = { kind: 'loan', id: loan.id };
  const fields: LedgerState = {};
  const sum = sums.cop.loans[loan.id] ?? 0;
  const persistedSeed = loan.seedBalance;
  if (persistedSeed == null) {
    fields.seedBalance = loan.cachedBalance - sum;
  } else if (persistedSeed + sum !== loan.cachedBalance) {
    const correct = persistedSeed + sum;
    fields.cachedBalance = correct;
    plan.changes.push({
      entity,
      name: loan.name,
      measure: 'balance',
      currency: null,
      current: loan.cachedBalance,
      correct,
    });
  }
  addPatch(plan, entity, fields, loanLedgerState(loan));
}

/** Compara todas las cachés con sus movimientos y arma la vista previa y lo que se escribiría. */
export function planRecalculation(input: RecalculationInput): RecalculationPlan {
  const { accounts, cards, loans, transactions } = input;
  // Sumado a la semilla da el valor correcto; restado de la caché actual, deduce la semilla que falta.
  const sums: MovementSums = {
    cop: recomputeBalances({ accounts: {}, cards: {}, loans: {} }, transactions),
    foreignAccounts: recomputeForeignAccounts({}, transactions),
    foreignCards: recomputeForeignCardDebts({}, transactions),
  };
  const plan: RecalculationPlan = { changes: [], seedBackfills: 0, patches: [] };
  for (const account of accounts) planAccount(plan, account, sums);
  for (const card of cards) planCard(plan, card, sums);
  for (const loan of loans) planLoan(plan, loan, sums);
  return plan;
}
