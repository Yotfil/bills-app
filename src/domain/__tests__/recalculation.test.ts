import { describe, expect, it } from 'vitest';
import {
  accountLedgerState,
  cardLedgerState,
  loanLedgerState,
  planRecalculation,
  sameLedgerState,
  type RecalculationInput,
  type RecalculationPlan,
} from '../recalculation';
import type { TransactionDraft } from '../types';
import { accountRef, cardRef, loanRef, makeAccount, makeCard, makeLoan, makeTxn } from './fixtures';

// Etapa 2, PR 6 — Recalcular con vista previa (CLAUDE.md §9.3): compara cada caché con semilla + Σ
// movimientos, en pesos y en divisa, y arma lo que se mostraría y lo que se escribiría.

const usdIncome = (accountId: string, foreignAmount: number, amount = 400_000): TransactionDraft =>
  makeTxn({
    type: 'income',
    source: null,
    destination: accountRef(accountId),
    categoryId: null,
    amount,
    foreignCurrency: 'USD',
    foreignAmount,
  });

const usdCardExpense = (cardId: string, foreignAmount: number): TransactionDraft =>
  makeTxn({
    type: 'expense',
    source: cardRef(cardId),
    amount: 200_000,
    foreignCurrency: 'USD',
    foreignAmount,
  });

const empty = { accounts: [], cards: [], loans: [], transactions: [] };

describe('planRecalculation — pesos', () => {
  it('si todo cuadra, no hay cambios ni escrituras', () => {
    const plan = planRecalculation({
      ...empty,
      accounts: [makeAccount({ initialBalance: 1_000_000, cachedBalance: 950_000 })],
      transactions: [makeTxn({ amount: 50_000 })],
    });
    expect(plan).toEqual({ changes: [], seedBackfills: 0, patches: [] });
  });

  it('una cuenta desfasada aparece en la vista previa y en lo que se escribe', () => {
    const account = makeAccount({
      name: 'Ahorros',
      initialBalance: 1_000_000,
      cachedBalance: 900_000,
    });
    const plan = planRecalculation({
      ...empty,
      accounts: [account],
      transactions: [makeTxn({ amount: 50_000 })],
    });
    expect(plan.changes).toEqual([
      {
        entity: accountRef('acc-1'),
        name: 'Ahorros',
        measure: 'balance',
        currency: null,
        current: 900_000,
        correct: 950_000,
      },
    ]);
    expect(plan.patches).toEqual([
      {
        entity: accountRef('acc-1'),
        fields: { cachedBalance: 950_000 },
        before: accountLedgerState(account),
      },
    ]);
  });

  it('una cuenta en pesos ignora los montos en divisa de movimientos viejos', () => {
    const plan = planRecalculation({
      ...empty,
      accounts: [makeAccount({ initialBalance: 0, cachedBalance: 400_000 })],
      transactions: [usdIncome('acc-1', 100)],
    });
    expect(plan).toEqual({ changes: [], seedBackfills: 0, patches: [] });
  });

  it('una tarjeta desfasada se corrige; sin semilla, se deduce y se guarda sin reportar cambio', () => {
    const withSeed = makeCard({
      id: 'tc-1',
      initialDebt: 100_000,
      cachedDebt: 90_000,
      initialForeignDebts: {},
    });
    const withoutSeed = makeCard({ id: 'tc-2', cachedDebt: 70_000, initialDebt: undefined });
    const plan = planRecalculation({
      ...empty,
      cards: [withSeed, withoutSeed],
      transactions: [
        makeTxn({ source: cardRef('tc-1'), amount: 20_000 }),
        makeTxn({ source: cardRef('tc-2'), amount: 30_000 }),
      ],
    });
    expect(plan.changes).toEqual([
      expect.objectContaining({
        entity: cardRef('tc-1'),
        measure: 'debt',
        current: 90_000,
        correct: 120_000,
      }),
    ]);
    // A tc-2 le faltan las dos semillas (pesos y divisa): las dos se guardan, y cuenta una vez.
    expect(plan.seedBackfills).toBe(1);
    expect(plan.patches.map((p) => [p.entity.id, p.fields])).toEqual([
      ['tc-1', { cachedDebt: 120_000 }],
      ['tc-2', { initialDebt: 40_000, initialForeignDebts: {} }],
    ]);
  });

  it('un crédito desfasado se corrige; sin semilla, se deduce y se guarda', () => {
    const payment = (loanId: string) =>
      makeTxn({
        type: 'debt_payment',
        amount: 500_000,
        categoryId: null,
        source: accountRef('acc-x'),
        destination: loanRef(loanId),
      });
    const withoutSeed = makeLoan({
      id: 'loan-2',
      cachedBalance: 4_500_000,
      seedBalance: undefined,
    });
    const plan = planRecalculation({
      ...empty,
      loans: [
        makeLoan({ id: 'loan-1', seedBalance: 10_000_000, cachedBalance: 10_000_000 }),
        withoutSeed,
      ],
      transactions: [payment('loan-1'), payment('loan-2')],
    });
    expect(plan.changes).toEqual([
      expect.objectContaining({
        entity: loanRef('loan-1'),
        measure: 'balance',
        correct: 9_500_000,
      }),
    ]);
    expect(plan.patches.map((p) => [p.entity.id, p.fields])).toEqual([
      ['loan-1', { cachedBalance: 9_500_000 }],
      ['loan-2', { seedBalance: 5_000_000 }],
    ]);
    expect(plan.seedBackfills).toBe(1);
  });

  it('un abono con intereses y seguro (D1) baja el crédito solo por el capital', () => {
    const plan = planRecalculation({
      ...empty,
      accounts: [makeAccount({ id: 'acc-x', initialBalance: 2_000_000, cachedBalance: 600_000 })],
      loans: [makeLoan({ id: 'loan-1', seedBalance: 10_000_000, cachedBalance: 8_600_000 })],
      transactions: [
        makeTxn({
          type: 'debt_payment',
          amount: 1_400_000,
          categoryId: null,
          source: accountRef('acc-x'),
          destination: loanRef('loan-1'),
          financeCost: 230_000,
        }),
      ],
    });
    // La cuenta ya estaba bien (bajó la cuota completa); el crédito tenía la cuota entera descontada.
    expect(plan.patches.map((p) => [p.entity.id, p.fields])).toEqual([
      ['loan-1', { cachedBalance: 8_830_000 }],
    ]);
  });
});

describe('planRecalculation — divisa', () => {
  const usdAccount = (partial = {}) =>
    makeAccount({
      id: 'acc-usd',
      name: 'Global66',
      foreignCurrency: 'USD',
      initialBalance: 400_000,
      cachedBalance: 800_000,
      initialForeignAmount: 100,
      foreignAmount: 200,
      ...partial,
    });

  it('reconstruye el monto en divisa desde su semilla y reporta la diferencia en esa moneda', () => {
    const plan = planRecalculation({
      ...empty,
      accounts: [usdAccount({ foreignAmount: 180 })],
      transactions: [usdIncome('acc-usd', 100)],
    });
    expect(plan.changes).toEqual([
      {
        entity: accountRef('acc-usd'),
        name: 'Global66',
        measure: 'balance',
        currency: 'USD',
        current: 180,
        correct: 200,
      },
    ]);
    expect(plan.patches[0]?.fields).toEqual({ foreignAmount: 200 });
  });

  it('el saldo en pesos de una cuenta en divisa se reporta como referencia', () => {
    const plan = planRecalculation({
      ...empty,
      accounts: [usdAccount({ cachedBalance: 700_000 })],
      transactions: [usdIncome('acc-usd', 100)],
    });
    expect(plan.changes).toEqual([
      expect.objectContaining({
        measure: 'cop_reference',
        currency: null,
        current: 700_000,
        correct: 800_000,
      }),
    ]);
  });

  it('sin semilla en divisa, la deduce del monto actual y la guarda sin reportar cambio', () => {
    const plan = planRecalculation({
      ...empty,
      accounts: [usdAccount({ initialForeignAmount: undefined, foreignAmount: 180 })],
      transactions: [usdIncome('acc-usd', 100)],
    });
    expect(plan.changes).toEqual([]);
    expect(plan.seedBackfills).toBe(1);
    expect(plan.patches[0]?.fields).toEqual({ initialForeignAmount: 80 });
  });

  it('no reporta diferencias por ruido de punto flotante', () => {
    const plan = planRecalculation({
      ...empty,
      accounts: [
        usdAccount({ initialForeignAmount: 0.1, foreignAmount: 0.1 + 0.2, cachedBalance: 800_000 }),
      ],
      transactions: [usdIncome('acc-usd', 0.2)],
    });
    expect(plan.changes).toEqual([]);
  });

  it('reconstruye la deuda en divisa de la tarjeta por moneda y conserva los demás pools', () => {
    const card = makeCard({
      id: 'tc-1',
      initialForeignDebts: {},
      foreignDebts: { USD: 40, EUR: 12 },
    });
    const plan = planRecalculation({
      ...empty,
      cards: [card],
      transactions: [
        usdCardExpense('tc-1', 50),
        makeTxn({
          source: cardRef('tc-1'),
          foreignCurrency: 'EUR',
          foreignAmount: 12,
          amount: 50_000,
        }),
      ],
    });
    // Los dos gastos son en divisa: la deuda en pesos no se mueve y el pool en EUR ya cuadra.
    expect(plan.changes).toEqual([
      expect.objectContaining({ measure: 'debt', currency: 'USD', current: 40, correct: 50 }),
    ]);
    expect(plan.patches[0]?.fields).toEqual({ foreignDebts: { USD: 50, EUR: 12 } });
  });

  it('una tarjeta sin semilla en divisa la deduce de la deuda actual', () => {
    const card = makeCard({ id: 'tc-1', foreignDebts: { USD: 70 } });
    const plan = planRecalculation({
      ...empty,
      cards: [card],
      transactions: [usdCardExpense('tc-1', 50)],
    });
    expect(plan.changes).toEqual([]);
    expect(plan.patches[0]?.fields).toEqual({ initialForeignDebts: { USD: 20 } });
  });

  // Etapa 2, PR 7 (D3): el abono a la deuda en dólares baja el pool en dólares y la cuenta en pesos;
  // la deuda en pesos de la tarjeta no se mueve.
  it('un abono a la deuda en dólares baja el pool en USD y deja intacta la deuda en pesos', () => {
    const card = makeCard({
      id: 'tc-1',
      initialDebt: 300_000,
      cachedDebt: 300_000,
      initialForeignDebts: { USD: 200 },
      foreignDebts: { USD: 200 },
    });
    const account = makeAccount({ initialBalance: 1_000_000, cachedBalance: 1_000_000 });
    const plan = planRecalculation({
      ...empty,
      accounts: [account],
      cards: [card],
      transactions: [
        makeTxn({
          type: 'debt_payment',
          categoryId: null,
          source: accountRef('acc-1'),
          destination: cardRef('tc-1'),
          amount: 480_000,
          destinationForeignCurrency: 'USD',
          destinationForeignAmount: 120.5,
        }),
      ],
    });
    expect(plan.changes).toEqual([
      expect.objectContaining({ measure: 'balance', current: 1_000_000, correct: 520_000 }),
      expect.objectContaining({ measure: 'debt', currency: 'USD', current: 200, correct: 79.5 }),
    ]);
    expect(plan.patches.find((p) => p.entity.kind === 'card')?.fields).toEqual({
      foreignDebts: { USD: 79.5 },
    });
  });
});

describe('planRecalculation — aplicar el plan lo deja sin nada pendiente', () => {
  // Lo que haría la escritura: cada parche pisa sus campos en la entidad.
  const applyPatches = (input: RecalculationInput, plan: RecalculationPlan): RecalculationInput => {
    const fieldsOf = (kind: string, id: string) =>
      plan.patches.find((p) => p.entity.kind === kind && p.entity.id === id)?.fields ?? {};
    return {
      accounts: input.accounts.map((a) => ({ ...a, ...fieldsOf('account', a.id) })),
      cards: input.cards.map((c) => ({ ...c, ...fieldsOf('card', c.id) })),
      loans: input.loans.map((l) => ({ ...l, ...fieldsOf('loan', l.id) })),
      transactions: input.transactions,
    };
  };

  const transactions = [
    makeTxn({ amount: 50_000 }),
    usdIncome('usd-1', 50),
    usdCardExpense('card-1', 20),
    makeTxn({ source: cardRef('card-1'), amount: 30_000 }),
    makeTxn({
      type: 'debt_payment',
      categoryId: null,
      source: accountRef('acc-1'),
      destination: loanRef('loan-1'),
      amount: 500_000,
    }),
  ];

  it('con cachés desfasadas: corrige y un segundo plan sale vacío', () => {
    const input: RecalculationInput = {
      accounts: [
        makeAccount({ initialBalance: 1_000_000, cachedBalance: 123 }),
        makeAccount({
          id: 'usd-1',
          foreignCurrency: 'USD',
          initialBalance: 400_000,
          cachedBalance: 1,
          initialForeignAmount: 100,
          foreignAmount: 7,
        }),
      ],
      cards: [
        makeCard({
          initialDebt: 0,
          cachedDebt: 5,
          initialForeignDebts: {},
          foreignDebts: { USD: 3 },
        }),
      ],
      loans: [makeLoan({ seedBalance: 10_000_000, cachedBalance: 9 })],
      transactions,
    };
    const plan = planRecalculation(input);
    expect(plan.changes).toHaveLength(6);

    expect(planRecalculation(applyPatches(input, plan))).toEqual({
      changes: [],
      seedBackfills: 0,
      patches: [],
    });
  });

  it('con entidades viejas sin semilla: las guarda y un segundo plan sale vacío', () => {
    const input: RecalculationInput = {
      accounts: [
        makeAccount({
          id: 'usd-1',
          foreignCurrency: 'USD',
          initialBalance: 400_000,
          cachedBalance: 800_000,
          foreignAmount: 150,
        }),
      ],
      cards: [makeCard({ cachedDebt: 130_000, foreignDebts: { USD: 25 }, initialDebt: undefined })],
      loans: [makeLoan({ cachedBalance: 9_500_000, seedBalance: undefined })],
      transactions,
    };
    const plan = planRecalculation(input);
    expect(plan.changes).toEqual([]);
    expect(plan.seedBackfills).toBe(3); // cuenta, tarjeta y crédito

    expect(planRecalculation(applyPatches(input, plan))).toEqual({
      changes: [],
      seedBackfills: 0,
      patches: [],
    });
  });
});

describe('estado de saldos (para releer al aplicar)', () => {
  it('es igual para la misma entidad y distinto si cambió una caché', () => {
    const card = makeCard({ cachedDebt: 10, foreignDebts: { USD: 1, EUR: 2 } });
    const sameOtherOrder = makeCard({ cachedDebt: 10, foreignDebts: { EUR: 2, USD: 1 } });
    expect(sameLedgerState(cardLedgerState(card), cardLedgerState(sameOtherOrder))).toBe(true);
    expect(
      sameLedgerState(
        cardLedgerState(card),
        cardLedgerState({ ...card, foreignDebts: { USD: 1.5, EUR: 2 } }),
      ),
    ).toBe(false);
    expect(
      sameLedgerState(cardLedgerState(card), cardLedgerState({ ...card, cachedDebt: 11 })),
    ).toBe(false);
  });

  it('trata un campo ausente como null', () => {
    const account = makeAccount();
    expect(accountLedgerState(account)).toEqual({
      cachedBalance: 0,
      initialBalance: 0,
      foreignAmount: null,
      initialForeignAmount: null,
    });
    expect(loanLedgerState(makeLoan())).toEqual({
      cachedBalance: 10_000_000,
      seedBalance: 10_000_000,
    });
  });
});
