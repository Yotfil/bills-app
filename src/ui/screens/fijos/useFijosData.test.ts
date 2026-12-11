import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFijosData } from './useFijosData';
import {
  accountRef,
  makeBudget,
  makeFixed,
  makeTemplate,
  makeTxn,
} from '../../../domain/__tests__/fixtures';
import type { FixedObligationMonthly } from '../../../domain/types';

// Datos de la pantalla de Fijos (CLAUDE.md §8.3). El diff plantilla→mes es del dominio y tiene sus
// tests; aquí se prueba lo que pone el hook: no proponer cambios mientras las plantillas cargan
// (sin plantillas, TODOS los fijos del mes parecerían huérfanos y caerían en "Quitar").
type Collection = { items: unknown[]; loading: boolean };
let collections: Record<string, Collection> = {};
let monthly: { items: FixedObligationMonthly[]; loading: boolean } = { items: [], loading: false };

// Cada repositorio expone una función con nombre propio; el `useUserCollection` falso la reconoce
// por ese nombre.
vi.mock('../../../data/accountRepository', () => ({
  subscribeAccounts: function subscribeAccounts() {},
}));
vi.mock('../../../data/cardRepository', () => ({ subscribeCards: function subscribeCards() {} }));
vi.mock('../../../data/loanRepository', () => ({ subscribeLoans: function subscribeLoans() {} }));
vi.mock('../../../data/categoryRepository', () => ({
  subscribeCategories: function subscribeCategories() {},
}));
vi.mock('../../../data/transactionRepository', () => ({
  subscribeTransactions: function subscribeTransactions() {},
}));
vi.mock('../../../data/budgetRepository', () => ({
  subscribeBudgets: function subscribeBudgets() {},
}));
vi.mock('../../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: function subscribeFixedTemplates() {},
}));
vi.mock('../../hooks/useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
vi.mock('../../hooks/useFixedMonthly', () => ({ useFixedMonthly: () => monthly }));

const MONTH = '2026-12';

describe('useFijosData — sincronización plantilla→mes', () => {
  beforeEach(() => {
    collections = {};
    monthly = {
      items: [
        makeFixed({ id: 'fx-luz', templateId: 'tpl-luz', month: MONTH }),
        makeFixed({ id: 'fx-agua', templateId: 'tpl-agua', month: MONTH, name: 'Agua' }),
      ],
      loading: false,
    };
  });

  it('mientras cargan las plantillas no propone cambios (ni "Quitar" todo el mes)', () => {
    collections.subscribeFixedTemplates = { items: [], loading: true };
    const { result } = renderHook(() => useFijosData(MONTH));
    expect(result.current.hasSyncChanges).toBe(false);
    expect(result.current.syncCount).toBe(0);
    expect(result.current.syncDiff.toRemove).toHaveLength(0);
    expect(result.current.syncDiff.toAdd).toHaveLength(0);
    expect(result.current.syncReady).toBe(false);
  });

  it('mientras carga el mes (al cambiarlo quedan los fijos del anterior) no propone cambios', () => {
    collections.subscribeFixedTemplates = {
      items: [makeTemplate({ id: 'tpl-luz' })],
      loading: false,
    };
    monthly = { ...monthly, loading: true };
    const { result } = renderHook(() => useFijosData(MONTH));
    expect(result.current.hasSyncChanges).toBe(false);
    expect(result.current.syncDiff.toRemove).toHaveLength(0);
    expect(result.current.syncReady).toBe(false);
  });

  it('con las plantillas cargadas, propone quitar el fijo cuya plantilla ya no existe', () => {
    collections.subscribeFixedTemplates = {
      items: [makeTemplate({ id: 'tpl-luz' })],
      loading: false,
    };
    const { result } = renderHook(() => useFijosData(MONTH));
    expect(result.current.syncReady).toBe(true);
    expect(result.current.hasSyncChanges).toBe(true);
    expect(result.current.syncDiff.toRemove.map((f) => f.id)).toEqual(['fx-agua']);
  });
});

describe('useFijosData — totales', () => {
  it('un fijo pagado de una categoría con presupuesto en Fijos cuenta una sola vez en Pagado', () => {
    collections = {
      subscribeBudgets: {
        items: [
          makeBudget({ categoryId: 'cat-mercado', monthlyLimit: 1_600_000, inChecklist: true }),
        ],
        loading: false,
      },
      subscribeTransactions: {
        items: [
          makeTxn({
            type: 'expense',
            amount: 120_000,
            categoryId: 'cat-mercado',
            source: accountRef('acc-1'),
            fixedMonthlyId: 'fx-cuota',
            periodMonth: MONTH,
          }),
        ],
        loading: false,
      },
    };
    monthly = {
      items: [
        makeFixed({
          id: 'fx-cuota',
          month: MONTH,
          categoryId: 'cat-mercado',
          budgetedAmount: 120_000,
          status: 'paid',
          paidAmount: 120_000,
          transactionId: 'txn-1',
        }),
      ],
      loading: false,
    };
    const { result } = renderHook(() => useFijosData(MONTH));
    expect(result.current.totals.paidAmount).toBe(120_000); // antes: 240.000
    expect(result.current.totals.unpaidAmount).toBe(1_480_000); // lo que le queda al tope
  });

  it('sin "Destinado": falta por salir = los sin pagar; "no aplica" queda fuera del total', () => {
    collections = {};
    monthly = {
      items: [
        makeFixed({ id: 'fx-luz', month: MONTH, budgetedAmount: 230_000 }),
        makeFixed({ id: 'fx-agua', month: MONTH, budgetedAmount: 45_000, notApplicable: true }),
        makeFixed({
          id: 'fx-gas',
          month: MONTH,
          budgetedAmount: 80_000,
          status: 'paid',
          paidAmount: 78_000,
          transactionId: 'txn-gas',
        }),
      ],
      loading: false,
    };
    const { result } = renderHook(() => useFijosData(MONTH));
    expect(result.current.totals).toEqual({
      unpaidAmount: 230_000,
      paidAmount: 78_000,
      counts: { unpaid: 1, paid: 1, notApplicable: 1, total: 2 },
    });
  });
});
