import { describe, it, expect } from 'vitest';
import { isUnexplained, unexplainedInMonth } from '../unexplained';
import type { TransactionDraft } from '../types';
import { accountRef, makeTxn } from './fixtures';

// Etapa 2, PR 10 (D7): lo "sin explicar" del mes.

function adjustment(partial: Partial<TransactionDraft>): TransactionDraft {
  return makeTxn({
    type: 'adjustment',
    categoryId: 'cat-ajuste',
    source: accountRef('acc-1'),
    adjustmentDirection: 'decrease',
    cuadre: 'unknown',
    periodMonth: '2026-12',
    ...partial,
  });
}

// En los tests el mes va en `periodMonth` (la UI pasa el mes de la fecha).
const monthOf = (t: TransactionDraft) => t.periodMonth ?? '';

describe('Sin explicar (D7)', () => {
  it('solo un ajuste con motivo "No sé" es sin explicar', () => {
    expect(isUnexplained(adjustment({}))).toBe(true);
    expect(isUnexplained(adjustment({ cuadre: null }))).toBe(false);
    expect(isUnexplained(adjustment({ cuadre: undefined }))).toBe(false);
    expect(isUnexplained(makeTxn({ type: 'expense', cuadre: 'bank_cost' }))).toBe(false);
  });

  it('suma faltantes y sobrantes del mes sin compensarlos', () => {
    const txns = [
      adjustment({ amount: 50_000, adjustmentDirection: 'decrease' }),
      adjustment({ amount: 50_000, adjustmentDirection: 'increase' }),
      adjustment({ amount: 7_000, periodMonth: '2026-11' }),
    ];
    const summary = unexplainedInMonth(txns, '2026-12', monthOf);
    expect(summary.total).toBe(100_000);
    expect(summary.entries).toHaveLength(2);
  });

  it('los ajustes viejos (sin motivo) y lo explicado no cuentan', () => {
    const txns = [
      adjustment({ amount: 30_000, cuadre: undefined }),
      makeTxn({
        type: 'expense',
        amount: 20_000,
        cuadre: 'unrecorded_expense',
        periodMonth: '2026-12',
      }),
    ];
    expect(unexplainedInMonth(txns, '2026-12', monthOf)).toEqual({ total: 0, entries: [] });
  });

  it('un cuadre en divisa cuenta por sus pesos del día', () => {
    const txns = [adjustment({ amount: 40_000, foreignCurrency: 'USD', foreignAmount: 10 })];
    expect(unexplainedInMonth(txns, '2026-12', monthOf).total).toBe(40_000);
  });
});
