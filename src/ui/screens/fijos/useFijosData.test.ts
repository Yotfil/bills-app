import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useFijosData } from './useFijosData';
import { makeFixed, makeTemplate } from '../../../domain/__tests__/fixtures';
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
