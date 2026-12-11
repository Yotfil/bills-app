import { describe, it, expect } from 'vitest';
import { monthlySummary } from '../summary';
import { accountRef, cardRef, makeTxn } from './fixtures';

// Sin categorías excluidas de los reportes de gasto (D6).
const NO_EXCLUSIONS: ReadonlySet<string> = new Set();

// CLAUDE.md §8.1 — Resumen del mes: Ingresos | Gastos | Flujo. Solo expense cuenta como
// gasto (§5.4); las transferencias/abonos no afectan ingresos ni gastos.

describe('monthlySummary', () => {
  it('suma ingresos y gastos, y calcula el flujo', () => {
    const txns = [
      makeTxn({
        type: 'income',
        amount: 3_000_000,
        source: null,
        destination: accountRef('a'),
        categoryId: null,
      }),
      makeTxn({ type: 'expense', amount: 200_000, categoryId: 'comidas' }),
      makeTxn({ type: 'expense', amount: 300_000, categoryId: 'mercado' }),
    ];
    const summary = monthlySummary(txns, NO_EXCLUSIONS);
    expect(summary.income).toBe(3_000_000);
    expect(summary.expense).toBe(500_000);
    expect(summary.flow).toBe(2_500_000);
  });

  it('ignora transferencias y abonos en ingresos y gastos', () => {
    const txns = [
      makeTxn({
        type: 'transfer',
        amount: 100_000,
        source: accountRef('a'),
        destination: accountRef('b'),
        categoryId: null,
      }),
      makeTxn({
        type: 'debt_payment',
        amount: 500_000,
        source: accountRef('a'),
        destination: cardRef('c'),
        categoryId: null,
      }),
    ];
    const summary = monthlySummary(txns, NO_EXCLUSIONS);
    expect(summary.income).toBe(0);
    expect(summary.expense).toBe(0);
    expect(summary.flow).toBe(0);
  });

  // Etapa 2, PR 8 (D14): una devolución o un cashback que llega a la tarjeta baja su deuda, pero no es
  // plata que entró: no cuenta en "Ingresos" ni en el flujo.
  it('una devolución a la tarjeta no cuenta como ingreso del mes', () => {
    const txns = [
      makeTxn({
        type: 'income',
        amount: 3_000_000,
        source: null,
        destination: accountRef('a'),
        categoryId: null,
      }),
      makeTxn({
        type: 'income',
        amount: 80_000,
        source: null,
        destination: cardRef('c'),
        categoryId: null,
      }),
      makeTxn({ type: 'expense', amount: 200_000, categoryId: 'comidas' }),
    ];
    const summary = monthlySummary(txns, NO_EXCLUSIONS);
    expect(summary.income).toBe(3_000_000);
    expect(summary.expense).toBe(200_000); // tampoco resta del gasto (se evalúa en la Etapa 3)
    expect(summary.flow).toBe(2_800_000);
  });

  it('flujo negativo cuando se gasta más de lo que entra', () => {
    const txns = [
      makeTxn({
        type: 'income',
        amount: 100_000,
        source: null,
        destination: accountRef('a'),
        categoryId: null,
      }),
      makeTxn({ type: 'expense', amount: 250_000, categoryId: 'ocio' }),
    ];
    expect(monthlySummary(txns, NO_EXCLUSIONS).flow).toBe(-150_000);
  });

  it('los costos del banco no son "Gastos" ni bajan el flujo (D6)', () => {
    const txns = [
      makeTxn({ type: 'expense', amount: 200_000, categoryId: 'comidas' }),
      makeTxn({ type: 'expense', amount: 12_000, categoryId: 'banco', cuadre: 'bank_cost' }),
    ];
    const summary = monthlySummary(txns, new Set(['banco']));
    expect(summary.expense).toBe(200_000);
    expect(summary.flow).toBe(-200_000);
  });
});
