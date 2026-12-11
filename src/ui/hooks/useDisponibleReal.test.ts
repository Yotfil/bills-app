import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useDisponibleReal } from './useDisponibleReal';
import { makeAccount, makeFixed, makeTemplate } from '../../domain/__tests__/fixtures';
import type { FixedObligationMonthly } from '../../domain/types';

// Disponible real de hoy (Etapa 3, D16 y D31). Lo que se prueba aquí es lo que pone el hook encima del
// dominio: no avisar "Aún no se generan los fijos" ni dar el número por bueno mientras algo carga.
type Collection = { items: unknown[]; loading: boolean };
let collections: Record<string, Collection> = {};
let monthly: { items: FixedObligationMonthly[]; loading: boolean } = { items: [], loading: false };

// Cada repositorio expone una función con nombre propio; el `useUserCollection` falso la reconoce
// por ese nombre.
vi.mock('../../data/accountRepository', () => ({
  subscribeAccounts: function subscribeAccounts() {},
}));
vi.mock('../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: function subscribeFixedTemplates() {},
}));
vi.mock('./useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
vi.mock('./useFixedMonthly', () => ({ useFixedMonthly: () => monthly }));
vi.mock('./useTodayKey', () => ({ useTodayKey: () => '2027-01-01' }));

const MONTH = '2027-01';

beforeEach(() => {
  collections = {
    subscribeAccounts: {
      items: [makeAccount({ id: 'nequi', cachedBalance: 1_000_000 })],
      loading: false,
    },
    subscribeFixedTemplates: { items: [makeTemplate()], loading: false },
  };
  monthly = { items: [], loading: false };
});

describe('useDisponibleReal', () => {
  it('con todo cargado y el mes sin fijos, avisa que aún no se generan', () => {
    const { result } = renderHook(() => useDisponibleReal());
    expect(result.current.loading).toBe(false);
    expect(result.current.missingFixedsMonth).toBe(MONTH);
  });

  it('mientras cargan los fijos no avisa nada y dice que está cargando', () => {
    monthly = { items: [], loading: true };
    const { result } = renderHook(() => useDisponibleReal());
    expect(result.current.loading).toBe(true);
    expect(result.current.missingFixedsMonth).toBeNull();
  });

  it('si aún llegan los fijos del mes anterior (cambio de mes con la app abierta), sigue cargando', () => {
    monthly = { items: [makeFixed({ month: '2026-12' })], loading: false };
    const { result } = renderHook(() => useDisponibleReal());
    expect(result.current.loading).toBe(true);
    expect(result.current.missingFixedsMonth).toBeNull();
  });

  it('mientras cargan las cuentas o las plantillas, también está cargando', () => {
    collections.subscribeAccounts = { items: [], loading: true };
    expect(renderHook(() => useDisponibleReal()).result.current.loading).toBe(true);

    collections.subscribeAccounts = { items: [], loading: false };
    collections.subscribeFixedTemplates = { items: [], loading: true };
    const { result } = renderHook(() => useDisponibleReal());
    expect(result.current.loading).toBe(true);
    expect(result.current.missingFixedsMonth).toBeNull();
  });

  it('descuenta los fijos del mes en curso sin pagar', () => {
    monthly = {
      items: [
        makeFixed({
          month: MONTH,
          budgetedAmount: 230_000,
          paymentMethod: { kind: 'account', id: 'nequi' },
        }),
      ],
      loading: false,
    };
    const { result } = renderHook(() => useDisponibleReal());
    expect(result.current.summary.total).toBe(770_000);
    expect(result.current.missingFixedsMonth).toBeNull();
  });
});
