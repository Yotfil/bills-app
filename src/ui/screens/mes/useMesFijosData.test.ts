import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMesFijosData } from './useMesFijosData';
import {
  accountRef,
  cardRef,
  makeAccount,
  makeBudget,
  makeFixed,
  makeTemplate,
} from '../../../domain/__tests__/fixtures';
import type { FixedObligationMonthly } from '../../../domain/types';

// Datos de la vista Fijos de Mes (CLAUDE.md §8.3). Los grupos, los totales, la nota y el diff
// plantilla→mes son del dominio y tienen sus tests; aquí se prueba lo que pone el hook: qué fijos
// entran, cuándo se muestra cada cosa y no proponer cambios mientras algo carga.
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
vi.mock('../../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: function subscribeFixedTemplates() {},
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  subscribeUnpaidFixeds: function subscribeUnpaidFixeds() {},
}));
vi.mock('../../hooks/useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
vi.mock('../../hooks/useFixedMonthly', () => ({ useFixedMonthly: () => monthly }));
vi.mock('../../hooks/useTodayKey', () => ({ useTodayKey: () => '2026-12-18' }));

const MONTH = '2026-12';

describe('useMesFijosData — sincronización plantilla→mes', () => {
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
    const { result } = renderHook(() => useMesFijosData(MONTH));
    expect(result.current.hasSyncChanges).toBe(false);
    expect(result.current.syncCount).toBe(0);
    expect(result.current.syncDiff.toRemove).toHaveLength(0);
    expect(result.current.syncDiff.toAdd).toHaveLength(0);
    expect(result.current.syncReady).toBe(false);
  });

  it('mientras carga el mes no propone cambios', () => {
    collections.subscribeFixedTemplates = {
      items: [makeTemplate({ id: 'tpl-luz' })],
      loading: false,
    };
    monthly = { ...monthly, loading: true };
    const { result } = renderHook(() => useMesFijosData(MONTH));
    expect(result.current.hasSyncChanges).toBe(false);
    expect(result.current.syncDiff.toRemove).toHaveLength(0);
    expect(result.current.syncReady).toBe(false);
  });

  it('con las plantillas cargadas, propone quitar el fijo cuya plantilla ya no existe', () => {
    collections.subscribeFixedTemplates = {
      items: [makeTemplate({ id: 'tpl-luz' })],
      loading: false,
    };
    const { result } = renderHook(() => useMesFijosData(MONTH));
    expect(result.current.syncReady).toBe(true);
    expect(result.current.hasSyncChanges).toBe(true);
    expect(result.current.syncDiff.toRemove.map((f) => f.id)).toEqual(['fx-agua']);
  });
});

describe('useMesFijosData — qué fijos entran', () => {
  beforeEach(() => {
    collections = {};
  });

  it('mientras carga el mes no muestra fijos: al cambiar de mes, los que hay son del anterior', () => {
    monthly = { items: [makeFixed({ id: 'nov-luz', month: '2026-11' })], loading: true };
    const { result } = renderHook(() => useMesFijosData(MONTH));
    expect(result.current.loading).toBe(true);
    expect(result.current.fijos).toEqual([]);
    expect(result.current.totals.counts.total).toBe(0);
    expect(result.current.syncReady).toBe(false);
  });

  it('cuenta todos los fijos del mes, también los que consumen de un presupuesto; los presupuestos no suman', () => {
    collections.subscribeBudgets = {
      items: [makeBudget({ categoryId: 'cat-mama', monthlyLimit: 1_600_000, inChecklist: true })],
      loading: false,
    };
    monthly = {
      items: [
        makeFixed({ id: 'fx-luz', month: MONTH, budgetedAmount: 230_000 }),
        makeFixed({
          id: 'fx-mama',
          month: MONTH,
          categoryId: 'cat-mama',
          budgetedAmount: 120_000,
          consumesBudget: true,
        }),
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
    const { result } = renderHook(() => useMesFijosData(MONTH));
    // Falta por salir = Luz + la bolsa. El tope del presupuesto de checklist (1.600.000) no entra.
    expect(result.current.totals).toEqual({
      unpaidAmount: 350_000,
      paidAmount: 78_000,
      counts: { unpaid: 2, paid: 1, notApplicable: 1, total: 3 },
    });
    expect(result.current.groups.manual.map((f) => f.id)).toEqual(['fx-luz', 'fx-mama']);
  });
});

describe('useMesFijosData — nota y aviso de meses pasados', () => {
  const nequi = makeAccount({ id: 'nequi' });
  const luz = makeFixed({ id: 'luz', budgetedAmount: 200_000, paymentMethod: accountRef('nequi') });
  const netflix = makeFixed({ id: 'nx', budgetedAmount: 50_000, paymentMethod: cardRef('tc') });
  const novLuz = makeFixed({ id: 'nov-luz', month: '2026-11' });

  beforeEach(() => {
    collections = {
      subscribeAccounts: { items: [nequi], loading: false },
      subscribeUnpaidFixeds: { items: [novLuz], loading: false },
    };
  });

  it('en el mes en curso: la nota dice lo que sale de cuentas y el aviso lista los meses pasados', () => {
    monthly = {
      items: [
        { ...luz, month: MONTH },
        { ...netflix, month: MONTH },
      ],
      loading: false,
    };
    const { result } = renderHook(() => useMesFijosData(MONTH));
    expect(result.current.note).toEqual({
      kind: 'partly_discounted',
      discounted: 200_000,
      hasCard: true,
    });
    expect(result.current.pastUnpaid).toEqual([{ month: '2026-11', count: 1 }]);
  });

  it('mientras cargan las cuentas no hay nota: sin ellas no se sabe qué descuenta el disponible', () => {
    // Con las cuentas sin cargar, un fijo que sale de una bolsa de ahorro parecería descontado.
    const cdt = makeAccount({ id: 'cdt', savingsBucket: true });
    const fromSavings = makeFixed({
      id: 'cdt-fijo',
      month: MONTH,
      paymentMethod: accountRef('cdt'),
    });
    monthly = { items: [fromSavings], loading: false };

    collections.subscribeAccounts = { items: [], loading: true };
    expect(renderHook(() => useMesFijosData(MONTH)).result.current.note).toBeNull();

    collections.subscribeAccounts = { items: [cdt], loading: false };
    expect(renderHook(() => useMesFijosData(MONTH)).result.current.note).toBeNull();

    // Y con una cuenta de uso, cargada, sí la hay.
    collections.subscribeAccounts = { items: [nequi], loading: false };
    monthly = { items: [{ ...luz, month: MONTH }], loading: false };
    expect(renderHook(() => useMesFijosData(MONTH)).result.current.note).toEqual({
      kind: 'all_discounted',
    });
  });

  it('un fijo con día de cobro que ya no se cobra solo va con los que paga el dueño', () => {
    monthly = {
      items: [
        makeFixed({ id: 'nov-netflix', month: '2026-11', autoPayDay: 28 }),
        makeFixed({ id: 'nov-luz', month: '2026-11' }),
      ],
      loading: false,
    };
    const { result } = renderHook(() => useMesFijosData('2026-11'));
    expect(result.current.groups.auto).toEqual([]);
    expect(result.current.groups.manual).toHaveLength(2);
  });

  it('en otro mes no hay nota ni aviso: los dos hablan de hoy', () => {
    monthly = { items: [novLuz], loading: false };
    const { result } = renderHook(() => useMesFijosData('2026-11'));
    expect(result.current.note).toBeNull();
    expect(result.current.pastUnpaid).toEqual([]);
  });
});
