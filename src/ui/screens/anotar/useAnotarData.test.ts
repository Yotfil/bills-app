import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { Timestamp } from 'firebase/firestore';
import { useAnotarData } from './useAnotarData';
import { makeAccount, makeBudget } from '../../../domain/__tests__/fixtures';
import { makeTransaction } from '../../testing/makeTransaction';
import type { Transaction } from '../../../domain/types';

// Datos de la pantalla Anotar (CLAUDE.md §16.1). Las reglas son del dominio y tienen sus tests; aquí
// se prueba lo que pone el hook: no calcular ni avisar mientras carga, el día de hoy y el orden de
// "lo último que anotaste". Sin Firestore: cada colección sale de una tabla del test.
type Collection = { items: unknown[]; loading: boolean };
let collections: Record<string, Collection> = {};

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
vi.mock('../../hooks/useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
vi.mock('../../hooks/useTodayKey', () => ({ useTodayKey: () => '2026-12-05' }));

const at = (day: number, hour = 12) => Timestamp.fromDate(new Date(2026, 11, day, hour));
/**
 * Gasto de Comidas del día `day` de diciembre, anotado a la hora `hour` del día `typedDay` (por
 * defecto, el mismo). `hour: null` = el servidor aún no lo confirma.
 */
const gasto = (
  id: string,
  day: number,
  hour: number | null,
  { amount = 10_000, typedDay = day }: { amount?: number; typedDay?: number } = {},
): Transaction =>
  makeTransaction({
    id,
    concept: id,
    amount,
    categoryId: 'cat-comidas',
    date: at(day),
    createdAt: hour === null ? (null as unknown as Timestamp) : at(typedDay, hour),
  });

function load(
  transactions: Transaction[],
  loading: { transactions?: boolean; budgets?: boolean } = {},
) {
  collections = {
    subscribeAccounts: { items: [makeAccount()], loading: false },
    subscribeTransactions: { items: transactions, loading: loading.transactions ?? false },
    subscribeBudgets: {
      items: [makeBudget({ categoryId: 'cat-comidas', monthlyLimit: 400_000 })],
      loading: loading.budgets ?? false,
    },
  };
  return renderHook(() => useAnotarData()).result.current;
}

beforeEach(() => {
  collections = {};
});

describe('useAnotarData', () => {
  it('mientras cargan los movimientos no calcula lo que queda ni avisa de ayer', () => {
    const data = load([], { transactions: true });
    expect(data.spending).toBeNull();
    expect(data.missedDay).toBeNull();
  });

  it('mientras cargan los presupuestos no calcula lo que queda', () => {
    expect(load([], { budgets: true }).spending).toBeNull();
  });

  it('lo que queda es del mes de hoy, con los días que faltan contando hoy', () => {
    const data = load([gasto('Almuerzo', 3, 13, { amount: 50_000 })]);
    expect(data.spending).toMatchObject({
      planned: 400_000,
      spent: 50_000,
      left: 350_000,
      daysLeft: 27, // del 5 al 31 de diciembre
    });
  });

  it('avisa de ayer si hay historia antes y ayer no se anotó nada', () => {
    expect(load([gasto('Pan', 3, 8)]).missedDay).toBe('2026-12-04');
    expect(load([gasto('Pan', 3, 8), gasto('Taxi', 4, 20)]).missedDay).toBeNull();
  });

  it('lo último va por la hora en que se anotó: lo pendiente primero y luego lo más reciente', () => {
    const data = load([
      // Llegan ordenados por fecha, como los da el repositorio.
      gasto('Hoy temprano', 5, 7),
      gasto('Pendiente', 5, null),
      gasto('De ayer, anotado hoy a las 9', 4, 9, { typedDay: 5 }),
      gasto('Anteayer', 3, 9),
    ]);
    expect(data.latest.map((t) => t.concept)).toEqual([
      'Pendiente',
      'De ayer, anotado hoy a las 9',
      'Hoy temprano',
      'Anteayer',
    ]);
  });
});
