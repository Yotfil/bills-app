import { describe, it, expect } from 'vitest';
import {
  buildCuadreMovement,
  cuadreAfterEdit,
  cuadreCurrencyError,
  cuadreDirection,
  cuadreNeedsRecalculation,
  cuadreReasons,
  cuadreRegisteredValue,
  daysSinceCuadre,
} from '../cuadrar';
import { transactionDelta } from '../ledger';
import { foreignDelta } from '../foreignLedger';
import { foreignCardDelta } from '../foreignCardLedger';
import { planRecalculation } from '../recalculation';
import { validateTransaction } from '../validation';
import type { BuildCuadreInput } from '../cuadrar';
import {
  accountRef,
  cardRef,
  loanRef,
  makeAccount,
  makeCard,
  makeLoan,
  makeTxn,
  STUB_TS,
} from './fixtures';

// Etapa 2, PR 10 (D5, D15): a qué se debió la diferencia de un cuadre y qué movimiento crea cada motivo.

const CATEGORIES = { adjustment: 'cat-ajuste', bankCosts: 'cat-banco' };

function input(partial: Partial<BuildCuadreInput>): BuildCuadreInput {
  return {
    entity: accountRef('acc-1'),
    registered: 800_000,
    real: 760_000,
    reason: 'unknown',
    date: STUB_TS,
    categories: CATEGORIES,
    ...partial,
  };
}

describe('Dirección del cuadre', () => {
  it('el valor real mayor que el registrado sube (increase); menor, baja (decrease)', () => {
    expect(cuadreDirection(800_000, 850_000)).toBe('increase');
    expect(cuadreDirection(800_000, 760_000)).toBe('decrease');
  });

  it('sin diferencia no hay dirección', () => {
    expect(cuadreDirection(800_000, 800_000)).toBeNull();
  });

  it('en divisa redondea a centavos: el ruido de coma flotante no es diferencia', () => {
    expect(cuadreDirection(0.1 + 0.2, 0.3)).toBeNull();
  });
});

describe('Motivos por entidad y dirección (D5)', () => {
  it('cuenta a la que le falta plata: gasto no anotado, costo del banco o no sé', () => {
    expect(cuadreReasons({ kind: 'account', direction: 'decrease', foreign: false })).toEqual([
      'unrecorded_expense',
      'bank_cost',
      'unknown',
    ]);
  });

  it('cuenta a la que le sobra plata: ingreso o rendimiento, o no sé', () => {
    expect(cuadreReasons({ kind: 'account', direction: 'increase', foreign: false })).toEqual([
      'income',
      'unknown',
    ]);
  });

  it('tarjeta en la que se debe más: compra no anotada, costo del banco o no sé', () => {
    expect(cuadreReasons({ kind: 'card', direction: 'increase', foreign: false })).toEqual([
      'unrecorded_expense',
      'bank_cost',
      'unknown',
    ]);
  });

  it('tarjeta en la que se debe menos: devolución o cashback, o no sé', () => {
    expect(cuadreReasons({ kind: 'card', direction: 'decrease', foreign: false })).toEqual([
      'card_refund',
      'unknown',
    ]);
  });

  it('en la deuda en divisa de una tarjeta no hay devolución (solo se anotan en pesos)', () => {
    expect(cuadreReasons({ kind: 'card', direction: 'decrease', foreign: true })).toEqual([
      'unknown',
    ]);
  });

  it('crédito en el que se debe más: intereses y seguros (costo del banco) o no sé', () => {
    expect(cuadreReasons({ kind: 'loan', direction: 'increase', foreign: false })).toEqual([
      'bank_cost',
      'unknown',
    ]);
  });

  it('crédito en el que se debe menos: solo no sé (un abono olvidado se anota como abono)', () => {
    expect(cuadreReasons({ kind: 'loan', direction: 'decrease', foreign: false })).toEqual([
      'unknown',
    ]);
  });

  it('una cuenta en divisa ofrece los mismos motivos que una en pesos', () => {
    expect(cuadreReasons({ kind: 'account', direction: 'decrease', foreign: true })).toEqual([
      'unrecorded_expense',
      'bank_cost',
      'unknown',
    ]);
    expect(cuadreReasons({ kind: 'account', direction: 'increase', foreign: true })).toEqual([
      'income',
      'unknown',
    ]);
  });
});

describe('Movimiento que crea cada motivo (D5)', () => {
  it('sin diferencia no crea nada', () => {
    expect(buildCuadreMovement(input({ registered: 500_000, real: 500_000 }))).toBeNull();
  });

  it('"No sé" crea el ajuste de siempre, marcado como sin explicar', () => {
    const txn = buildCuadreMovement(input({ reason: 'unknown', note: 'revisar' }))!;
    expect(txn).toMatchObject({
      type: 'adjustment',
      amount: 40_000,
      categoryId: 'cat-ajuste',
      source: accountRef('acc-1'),
      destination: null,
      adjustmentDirection: 'decrease',
      note: 'revisar',
      cuadre: 'unknown',
    });
    expect(transactionDelta(txn).accounts['acc-1']).toBe(-40_000);
  });

  // CLAUDE.md §12.1 (reconciliación): el ajuste lleva el desfase exacto en la dirección que corresponde.
  it('"No sé" con el saldo real MAYOR crea un ajuste increase por el desfase exacto', () => {
    const txn = buildCuadreMovement(
      input({ registered: 800_000, real: 850_000, reason: 'unknown' }),
    )!;
    expect(txn).toMatchObject({ adjustmentDirection: 'increase', amount: 50_000 });
    expect(transactionDelta(txn).accounts['acc-1']).toBe(50_000);
  });

  it('"No sé" en una tarjeta o un crédito ajusta su deuda o su saldo', () => {
    const card = buildCuadreMovement(
      input({ entity: cardRef('c'), registered: 100, real: 70, reason: 'unknown' }),
    )!;
    expect(transactionDelta(card).cards['c']).toBe(-30);
    const loan = buildCuadreMovement(
      input({ entity: loanRef('l'), registered: 100, real: 130, reason: 'unknown' }),
    )!;
    expect(transactionDelta(loan).loans['l']).toBe(30);
  });

  it('"Gasto que no anoté" en una cuenta crea un gasto real con la categoría elegida', () => {
    const txn = buildCuadreMovement(
      input({ reason: 'unrecorded_expense', expenseCategoryId: 'cat-otros' }),
    )!;
    expect(txn).toMatchObject({
      type: 'expense',
      amount: 40_000,
      categoryId: 'cat-otros',
      source: accountRef('acc-1'),
      destination: null,
      adjustmentDirection: null,
      tags: [],
      cuadre: 'unrecorded_expense',
    });
    expect(transactionDelta(txn).accounts['acc-1']).toBe(-40_000);
  });

  it('"Gasto que no anoté" sin categoría es un error de quien llama', () => {
    expect(() => buildCuadreMovement(input({ reason: 'unrecorded_expense' }))).toThrow();
  });

  it('un costo del banco en una cuenta es un gasto en "Costos del banco"', () => {
    const txn = buildCuadreMovement(input({ reason: 'bank_cost' }))!;
    expect(txn).toMatchObject({
      type: 'expense',
      categoryId: 'cat-banco',
      source: accountRef('acc-1'),
      cuadre: 'bank_cost',
    });
  });

  it('un ingreso o rendimiento en una cuenta es un ingreso que llega a ella', () => {
    const txn = buildCuadreMovement(
      input({ reason: 'income', registered: 800_000, real: 812_345 }),
    )!;
    expect(txn).toMatchObject({
      type: 'income',
      amount: 12_345,
      categoryId: null,
      source: null,
      destination: accountRef('acc-1'),
      cuadre: 'income',
    });
    expect(transactionDelta(txn).accounts['acc-1']).toBe(12_345);
  });

  it('una compra no anotada con la tarjeta sube su deuda', () => {
    const txn = buildCuadreMovement(
      input({
        entity: cardRef('card-1'),
        registered: 1_000_000,
        real: 1_090_000,
        reason: 'unrecorded_expense',
        expenseCategoryId: 'cat-comidas',
      }),
    )!;
    expect(txn).toMatchObject({ type: 'expense', source: cardRef('card-1'), amount: 90_000 });
    expect(transactionDelta(txn).cards['card-1']).toBe(90_000);
  });

  it('la cuota de manejo de la tarjeta es un costo del banco que sube su deuda', () => {
    const txn = buildCuadreMovement(
      input({ entity: cardRef('card-1'), registered: 0, real: 35_000, reason: 'bank_cost' }),
    )!;
    expect(txn).toMatchObject({
      type: 'expense',
      categoryId: 'cat-banco',
      source: cardRef('card-1'),
    });
    expect(transactionDelta(txn).cards['card-1']).toBe(35_000);
  });

  it('una devolución o cashback es un ingreso que llega a la tarjeta y baja su deuda', () => {
    const txn = buildCuadreMovement(
      input({
        entity: cardRef('card-1'),
        registered: 500_000,
        real: 480_000,
        reason: 'card_refund',
      }),
    )!;
    expect(txn).toMatchObject({
      type: 'income',
      source: null,
      destination: cardRef('card-1'),
      amount: 20_000,
      cuadre: 'card_refund',
    });
    expect(transactionDelta(txn).cards['card-1']).toBe(-20_000);
  });

  it('los intereses que atrapa el cuadre de un crédito son un gasto con origen en el crédito', () => {
    const txn = buildCuadreMovement(
      input({
        entity: loanRef('loan-1'),
        registered: 20_000_000,
        real: 20_150_000,
        reason: 'bank_cost',
      }),
    )!;
    expect(txn).toMatchObject({
      type: 'expense',
      categoryId: 'cat-banco',
      source: loanRef('loan-1'),
      amount: 150_000,
      cuadre: 'bank_cost',
    });
    expect(transactionDelta(txn).loans['loan-1']).toBe(150_000);
  });

  it('un motivo que no aplica a la entidad y dirección es un error de quien llama', () => {
    // A una cuenta le sobra plata: "gasto que no anoté" no tiene sentido.
    expect(() =>
      buildCuadreMovement(
        input({ registered: 100, real: 200, reason: 'unrecorded_expense', expenseCategoryId: 'x' }),
      ),
    ).toThrow();
    expect(() =>
      buildCuadreMovement(input({ entity: loanRef('l'), reason: 'card_refund' })),
    ).toThrow();
  });

  it('todos los movimientos que crea pasan la validación', () => {
    const cases: BuildCuadreInput[] = [
      input({ reason: 'unknown' }),
      input({ reason: 'unrecorded_expense', expenseCategoryId: 'cat-otros' }),
      input({ reason: 'bank_cost' }),
      input({ reason: 'income', registered: 1, real: 2 }),
      input({
        entity: cardRef('c'),
        registered: 1,
        real: 2,
        reason: 'unrecorded_expense',
        expenseCategoryId: 'x',
      }),
      input({ entity: cardRef('c'), registered: 1, real: 2, reason: 'bank_cost' }),
      input({ entity: cardRef('c'), registered: 2, real: 1, reason: 'card_refund' }),
      input({ entity: loanRef('l'), registered: 1, real: 2, reason: 'bank_cost' }),
      input({ entity: loanRef('l'), registered: 2, real: 1, reason: 'unknown' }),
    ];
    for (const c of cases) expect(validateTransaction(buildCuadreMovement(c)!)).toEqual([]);
  });
});

describe('Cuadre en divisa', () => {
  const foreign = { currency: 'USD', rateToCop: 4_000 };

  it('un gasto no anotado en una cuenta en divisa va en su moneda, con su COP del día', () => {
    const txn = buildCuadreMovement(
      input({
        registered: 120.5,
        real: 100.25,
        reason: 'unrecorded_expense',
        expenseCategoryId: 'cat-otros',
        foreign,
      }),
    )!;
    expect(txn).toMatchObject({
      type: 'expense',
      foreignCurrency: 'USD',
      foreignAmount: 20.25,
      amount: 81_000,
    });
    expect(foreignDelta(txn)).toEqual([{ accountId: 'acc-1', amount: -20.25 }]);
    expect(validateTransaction(txn)).toEqual([]);
  });

  it('un rendimiento en una cuenta en divisa es un ingreso en su moneda', () => {
    const txn = buildCuadreMovement(
      input({ registered: 100, real: 100.5, reason: 'income', foreign }),
    )!;
    expect(txn).toMatchObject({ type: 'income', foreignAmount: 0.5, amount: 2_000 });
    expect(foreignDelta(txn)).toEqual([{ accountId: 'acc-1', amount: 0.5 }]);
    expect(validateTransaction(txn)).toEqual([]);
  });

  it('"No sé" en divisa es el ajuste en divisa de siempre, marcado como sin explicar', () => {
    const txn = buildCuadreMovement(
      input({ registered: 100, real: 90, reason: 'unknown', foreign }),
    )!;
    expect(txn).toMatchObject({
      type: 'adjustment',
      adjustmentDirection: 'decrease',
      foreignAmount: 10,
      amount: 40_000,
      cuadre: 'unknown',
    });
  });

  it('un monto en pesos nunca queda en 0 por una diferencia de centavos', () => {
    const txn = buildCuadreMovement(
      input({
        registered: 100,
        real: 99.99,
        reason: 'bank_cost',
        foreign: { currency: 'USD', rateToCop: 10 },
      }),
    )!;
    expect(txn.amount).toBe(1);
  });

  it('un costo del banco en la deuda en dólares de una tarjeta sube ese pool', () => {
    const txn = buildCuadreMovement(
      input({ entity: cardRef('card-1'), registered: 50, real: 53, reason: 'bank_cost', foreign }),
    )!;
    expect(foreignCardDelta(txn)).toEqual([{ cardId: 'card-1', currency: 'USD', amount: 3 }]);
    expect(transactionDelta(txn).cards['card-1']).toBeUndefined();
    expect(validateTransaction(txn)).toEqual([]);
  });

  it('un crédito no se cuadra en divisa (los créditos son en pesos)', () => {
    expect(() =>
      buildCuadreMovement(
        input({ entity: loanRef('l'), registered: 1, real: 2, reason: 'bank_cost', foreign }),
      ),
    ).toThrow();
  });
});

describe('Contra qué se calcula el cuadre (D15)', () => {
  it('si la caché de la entidad no coincide con sus movimientos, pide Recalcular antes de cuadrar', () => {
    const account = makeAccount({ id: 'acc-1', initialBalance: 100_000, cachedBalance: 90_000 });
    const plan = planRecalculation({
      accounts: [account],
      cards: [],
      loans: [],
      transactions: [makeTxn({ amount: 5_000, source: accountRef('acc-1') })],
    });
    expect(cuadreNeedsRecalculation(plan, accountRef('acc-1'), null)).toBe(true);
    expect(cuadreNeedsRecalculation(plan, accountRef('otra'), null)).toBe(false);
  });

  it('en una cuenta en divisa solo mira su saldo en esa moneda, no la referencia en pesos', () => {
    const usd = makeAccount({
      id: 'usd',
      foreignCurrency: 'USD',
      initialBalance: 400_000,
      cachedBalance: 380_000, // referencia en pesos desfasada
      initialForeignAmount: 100,
      foreignAmount: 100, // el saldo en dólares está al día
    });
    const plan = planRecalculation({ accounts: [usd], cards: [], loans: [], transactions: [] });
    expect(plan.changes.map((c) => c.measure)).toEqual(['cop_reference']);
    expect(cuadreNeedsRecalculation(plan, accountRef('usd'), 'USD')).toBe(false);

    const behind = planRecalculation({
      accounts: [{ ...usd, foreignAmount: 90 }],
      cards: [],
      loans: [],
      transactions: [],
    });
    expect(cuadreNeedsRecalculation(behind, accountRef('usd'), 'USD')).toBe(true);
  });

  it('en una tarjeta separa la deuda en pesos de la deuda en dólares', () => {
    const card = makeCard({
      id: 'tc',
      initialDebt: 0,
      cachedDebt: 0,
      initialForeignDebts: { USD: 0 },
      foreignDebts: { USD: 25 }, // la deuda en dólares está desfasada
    });
    const plan = planRecalculation({ accounts: [], cards: [card], loans: [], transactions: [] });
    expect(cuadreNeedsRecalculation(plan, cardRef('tc'), null)).toBe(false);
    expect(cuadreNeedsRecalculation(plan, cardRef('tc'), 'USD')).toBe(true);
  });

  it('con la caché al día no pide nada', () => {
    const account = makeAccount({ id: 'acc-1', initialBalance: 100_000, cachedBalance: 95_000 });
    const plan = planRecalculation({
      accounts: [account],
      cards: [],
      loans: [],
      transactions: [makeTxn({ amount: 5_000, source: accountRef('acc-1') })],
    });
    expect(cuadreNeedsRecalculation(plan, accountRef('acc-1'), null)).toBe(false);
  });
});

describe('Motivo al editar un movimiento de cuadre', () => {
  it('se conserva mientras corresponda al movimiento editado', () => {
    expect(cuadreAfterEdit('bank_cost', { type: 'expense', destination: null })).toBe('bank_cost');
    expect(cuadreAfterEdit('unknown', { type: 'adjustment', destination: null })).toBe('unknown');
  });

  it('se pierde si el movimiento pasó a ser otra cosa', () => {
    expect(
      cuadreAfterEdit('income', { type: 'transfer', destination: accountRef('b') }),
    ).toBeNull();
    expect(
      cuadreAfterEdit('card_refund', { type: 'income', destination: accountRef('b') }),
    ).toBeNull();
  });

  it('sin motivo previo no le pone uno', () => {
    expect(cuadreAfterEdit(null, { type: 'expense', destination: null })).toBeNull();
    expect(cuadreAfterEdit(undefined, { type: 'expense', destination: null })).toBeNull();
  });
});

describe('Contra qué valor se cuadra cada entidad (PR 11)', () => {
  const pesos = makeAccount({ cachedBalance: 500_000 });
  const usd = makeAccount({ foreignCurrency: 'USD', foreignAmount: 120.5, cachedBalance: 480_000 });
  const card = makeCard({ cachedDebt: 900_000, foreignDebts: { USD: 30 } });
  const loan = makeLoan({ cachedBalance: 10_000_000 });

  it('la cuenta en pesos por su saldo; la de divisa por su saldo en esa moneda', () => {
    expect(cuadreRegisteredValue({ kind: 'account', entity: pesos }, null)).toBe(500_000);
    expect(cuadreRegisteredValue({ kind: 'account', entity: usd }, 'USD')).toBe(120.5);
  });

  it('la tarjeta por su deuda en pesos o por la de la divisa (0 si no debe nada en ella)', () => {
    expect(cuadreRegisteredValue({ kind: 'card', entity: card }, null)).toBe(900_000);
    expect(cuadreRegisteredValue({ kind: 'card', entity: card }, 'USD')).toBe(30);
    expect(cuadreRegisteredValue({ kind: 'card', entity: card }, 'EUR')).toBe(0);
  });

  it('el crédito por su saldo', () => {
    expect(cuadreRegisteredValue({ kind: 'loan', entity: loan }, null)).toBe(10_000_000);
  });

  it('una cuenta solo se cuadra en su moneda y un crédito solo en pesos', () => {
    expect(cuadreCurrencyError({ kind: 'account', entity: pesos }, null)).toBeNull();
    expect(cuadreCurrencyError({ kind: 'account', entity: pesos }, 'USD')).not.toBeNull();
    expect(cuadreCurrencyError({ kind: 'account', entity: usd }, null)).not.toBeNull();
    expect(cuadreCurrencyError({ kind: 'account', entity: usd }, 'USD')).toBeNull();
    expect(cuadreCurrencyError({ kind: 'card', entity: card }, 'EUR')).toBeNull();
    expect(cuadreCurrencyError({ kind: 'loan', entity: loan }, 'USD')).not.toBeNull();
  });
});

describe('Días desde el último cuadre', () => {
  const now = new Date(2026, 11, 10, 9, 0);

  it('nunca cuadrada: null', () => {
    expect(daysSinceCuadre(null, now)).toBeNull();
  });

  it('cuenta días de calendario, no horas', () => {
    expect(daysSinceCuadre(new Date(2026, 11, 10, 8, 0), now)).toBe(0);
    expect(daysSinceCuadre(new Date(2026, 11, 9, 23, 0), now)).toBe(1);
    expect(daysSinceCuadre(new Date(2026, 11, 4, 12, 0), now)).toBe(6);
  });

  it('una fecha en el futuro (reloj adelantado de otro dispositivo) cuenta como hoy', () => {
    expect(daysSinceCuadre(new Date(2026, 11, 11, 8, 0), now)).toBe(0);
  });
});
