import { describe, it, expect } from 'vitest';
import {
  bankCostsCategoryIds,
  budgetStatus,
  spendByCategory,
  spendExcludedCategoryIds,
  totalBankCosts,
  totalHormiga,
  totalIncome,
  totalSpend,
} from '../reports';
import { accountRef, cardRef, loanRef, makeTxn } from './fixtures';
import { HORMIGA_TAG } from '../types';

// Sin categorías excluidas de los reportes de gasto (D6).
const NO_EXCLUSIONS: ReadonlySet<string> = new Set();

// CLAUDE.md §12.1 — Reportes de gasto, hormiga y presupuestos. Regla de oro (§5.4):
// transfer, debt_payment y adjustment NUNCA cuentan como gasto.

describe('Reportes de gasto', () => {
  const mixed = [
    makeTxn({ type: 'expense', amount: 30_000, categoryId: 'comidas' }),
    makeTxn({ type: 'expense', amount: 20_000, categoryId: 'comidas' }),
    makeTxn({ type: 'expense', amount: 100_000, categoryId: 'mercado' }),
    makeTxn({
      type: 'income',
      amount: 500_000,
      source: null,
      destination: accountRef('a'),
      categoryId: null,
    }),
    makeTxn({
      type: 'transfer',
      amount: 200_000,
      source: accountRef('a'),
      destination: accountRef('b'),
      categoryId: null,
    }),
    makeTxn({
      type: 'debt_payment',
      amount: 300_000,
      source: accountRef('a'),
      destination: cardRef('c'),
      categoryId: null,
    }),
    makeTxn({
      type: 'adjustment',
      amount: 10_000,
      source: accountRef('a'),
      categoryId: 'ajuste',
      adjustmentDirection: 'increase',
    }),
  ];

  it('el total de gasto excluye transfer, debt_payment, adjustment e income', () => {
    expect(totalSpend(mixed, NO_EXCLUSIONS)).toBe(150_000); // 30k + 20k + 100k
  });

  it('agrupa el gasto por categoría (solo expense)', () => {
    expect(spendByCategory(mixed, NO_EXCLUSIONS)).toEqual({ comidas: 50_000, mercado: 100_000 });
  });

  it('un debt_payment a crédito tampoco cuenta como gasto', () => {
    const txns = [
      makeTxn({
        type: 'debt_payment',
        amount: 1_000_000,
        source: accountRef('a'),
        destination: loanRef('l'),
        categoryId: null,
      }),
    ];
    expect(totalSpend(txns, NO_EXCLUSIONS)).toBe(0);
  });
});

describe('Etiqueta hormiga (§5.8)', () => {
  it('suma los gastos con tag hormiga cruzando categorías; ignora los que no la tienen', () => {
    const txns = [
      makeTxn({ type: 'expense', amount: 8_000, categoryId: 'comidas', tags: [HORMIGA_TAG] }),
      makeTxn({ type: 'expense', amount: 5_000, categoryId: 'transporte', tags: [HORMIGA_TAG] }),
      makeTxn({ type: 'expense', amount: 100_000, categoryId: 'mercado', tags: [] }),
    ];
    expect(totalHormiga(txns, NO_EXCLUSIONS)).toBe(13_000);
  });
});

describe('Presupuestos por categoría (§5.9)', () => {
  it('consumo = Σ gastos de la categoría; restante = tope − consumo', () => {
    const txns = [
      makeTxn({ type: 'expense', amount: 120_000, categoryId: 'ocio' }),
      makeTxn({ type: 'expense', amount: 150_000, categoryId: 'ocio' }),
      makeTxn({ type: 'expense', amount: 90_000, categoryId: 'comidas' }),
    ];
    const status = budgetStatus(txns, 'ocio', 400_000);
    expect(status.consumed).toBe(270_000);
    expect(status.remaining).toBe(130_000);
    expect(status.exceeded).toBe(false);
  });

  it('marca exceeded cuando se supera el tope', () => {
    const txns = [makeTxn({ type: 'expense', amount: 450_000, categoryId: 'ocio' })];
    expect(budgetStatus(txns, 'ocio', 400_000).exceeded).toBe(true);
  });
});

// Etapa 2, PR 8 (D14): el total de "Ingresos" es la plata que ENTRÓ a una cuenta. Una devolución o
// un cashback que llega a la tarjeta solo baja su deuda.
describe('totalIncome', () => {
  const income = (amount: number, destination: ReturnType<typeof accountRef>) =>
    makeTxn({ type: 'income', amount, source: null, destination, categoryId: null });

  it('suma los ingresos que llegan a una cuenta', () => {
    expect(totalIncome([income(500_000, accountRef('a')), income(20_000, accountRef('b'))])).toBe(
      520_000,
    );
  });

  it('deja fuera la devolución a una tarjeta y lo que no es ingreso', () => {
    const txns = [
      income(500_000, accountRef('a')),
      income(35_000, cardRef('tc')),
      makeTxn({ type: 'expense', amount: 10_000, categoryId: 'comidas' }),
      makeTxn({
        type: 'transfer',
        amount: 70_000,
        source: accountRef('a'),
        destination: accountRef('b'),
        categoryId: null,
      }),
    ];
    expect(totalIncome(txns)).toBe(500_000);
  });
});

// Etapa 2, PR 10 (D6, D13): los gastos en una categoría que no entra en los reportes ("Costos del
// banco") quedan fuera de todo cálculo de gasto y se ven aparte.
describe('Categorías fuera de los reportes de gasto (D6)', () => {
  const excluded = spendExcludedCategoryIds([
    { id: 'comidas', includeInSpendReports: true },
    { id: 'banco', includeInSpendReports: false },
    { id: 'ajuste', includeInSpendReports: false },
  ]);
  const txns = [
    makeTxn({ type: 'expense', amount: 30_000, categoryId: 'comidas', tags: [HORMIGA_TAG] }),
    makeTxn({ type: 'expense', amount: 4_000, categoryId: 'banco', tags: [HORMIGA_TAG] }),
    makeTxn({
      type: 'expense',
      amount: 150_000,
      categoryId: 'banco',
      source: loanRef('l'),
      cuadre: 'bank_cost',
    }),
  ];

  it('excluye las categorías con includeInSpendReports en false', () => {
    expect([...excluded].sort()).toEqual(['ajuste', 'banco']);
  });

  it('una categoría sin el campo no se excluye', () => {
    const legacy = [{ id: 'vieja' } as { id: string; includeInSpendReports: boolean }];
    expect(spendExcludedCategoryIds(legacy).size).toBe(0);
  });

  it('no cuentan en el total de gasto, por categoría ni en antojos', () => {
    expect(totalSpend(txns, excluded)).toBe(30_000);
    expect(spendByCategory(txns, excluded)).toEqual({ comidas: 30_000 });
    expect(totalHormiga(txns, excluded)).toBe(30_000);
  });

  it('sin exclusiones cuentan como cualquier gasto', () => {
    expect(totalSpend(txns, NO_EXCLUSIONS)).toBe(184_000);
  });

  it('los costos del banco suman lo que atrapó Cuadrar y los intereses de las cuotas (D13)', () => {
    const withCuota = [
      ...txns,
      makeTxn({
        type: 'debt_payment',
        amount: 1_400_000,
        source: accountRef('a'),
        destination: loanRef('l'),
        categoryId: null,
        financeCost: 320_000,
      }),
    ];
    expect(totalBankCosts(withCuota, new Set(['banco']))).toBe(474_000);
  });

  it('reconoce la categoría de sistema por su nombre, aunque esté repetida', () => {
    const ids = bankCostsCategoryIds([
      { id: 'banco', name: 'Costos del banco', isSystem: true },
      { id: 'banco-2', name: 'Costos del banco', isSystem: true },
      { id: 'mia', name: 'Costos del banco', isSystem: false },
      { id: 'ajuste', name: 'Ajuste / Reconciliación', isSystem: true },
    ]);
    expect([...ids].sort()).toEqual(['banco', 'banco-2']);
    const twoCats = [
      makeTxn({ type: 'expense', amount: 4_000, categoryId: 'banco' }),
      makeTxn({ type: 'expense', amount: 6_000, categoryId: 'banco-2' }),
    ];
    expect(totalBankCosts(twoCats, ids)).toBe(10_000);
  });

  it('sin la categoría aún creada, solo cuentan los intereses de las cuotas', () => {
    const cuota = makeTxn({
      type: 'debt_payment',
      amount: 1_000_000,
      source: accountRef('a'),
      destination: loanRef('l'),
      categoryId: null,
      financeCost: 90_000,
    });
    expect(totalBankCosts([...txns, cuota], new Set())).toBe(90_000);
  });
});
