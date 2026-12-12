import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { MesPresupuestosView } from './MesPresupuestosView';
import { accountRef, makeBudget, makeTxn } from '../../../domain/__tests__/fixtures';
import { useSessionStore } from '../../../store/sessionStore';
import { useToastStore } from '../../../store/toastStore';
import type { MesOutletContext } from './MesOutletContext';

// Vista Presupuestos de Mes, interina hasta el PR 4 de la Etapa 3: los presupuestos de checklist con lo
// consumido en el mes, el tope de este mes y "ya estaba pagado".
type Collection = { items: unknown[]; loading: boolean };
let collections: Record<string, Collection> = {};

const repo = vi.hoisted(() => ({
  setBudgetManualPaid: vi.fn(async () => {}),
  setBudgetMonthOverride: vi.fn(async () => {}),
}));
vi.mock('../../../data/budgetRepository', () => ({
  ...repo,
  subscribeBudgets: function subscribeBudgets() {},
}));
vi.mock('../../../data/categoryRepository', () => ({
  subscribeCategories: function subscribeCategories() {},
}));
vi.mock('../../../data/transactionRepository', () => ({
  subscribeTransactions: function subscribeTransactions() {},
}));
vi.mock('../../hooks/useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
// El tope mensual de antojos tiene sus propios tests.
vi.mock('../budgets/HormigaBudgetCard', () => ({ HormigaBudgetCard: () => null }));

const MONTH = '2026-12';
const context: MesOutletContext = { month: MONTH, setMonth: vi.fn() };

function renderView() {
  return render(
    <MemoryRouter initialEntries={['/mes/presupuestos']}>
      <Routes>
        <Route path="/mes" element={<Outlet context={context} />}>
          <Route path="presupuestos" element={<MesPresupuestosView />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const spend = (categoryId: string, amount: number, periodMonth = MONTH) =>
  makeTxn({ type: 'expense', amount, categoryId, source: accountRef('acc-1'), periodMonth });

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({ user: { uid: 'uid-1', email: 'a@test.com' } as never });
  useToastStore.setState({ toast: null, error: null });
  collections = {
    subscribeCategories: {
      items: [
        { id: 'cat-mercado', name: 'Mercado' },
        { id: 'cat-comidas', name: 'Comidas' },
        { id: 'cat-ocio', name: 'Ocio' },
      ],
      loading: false,
    },
    subscribeBudgets: {
      items: [
        makeBudget({ id: 'b-mercado', categoryId: 'cat-mercado', inChecklist: true }),
        makeBudget({
          id: 'b-comidas',
          categoryId: 'cat-comidas',
          monthlyLimit: 400_000,
          monthlyOverrides: { [MONTH]: 900_000 },
          inChecklist: true,
        }),
        makeBudget({ id: 'b-ocio', categoryId: 'cat-ocio' }), // sin "Mostrar en Mes"
      ],
      loading: false,
    },
    subscribeTransactions: {
      items: [
        spend('cat-comidas', 120_000),
        spend('cat-comidas', 50_000, '2026-11'), // de otro mes contable
      ],
      loading: false,
    },
  };
});

describe('Mes › Presupuestos (interina)', () => {
  it('muestra solo los presupuestos de checklist, por nombre de categoría', () => {
    renderView();
    const names = screen
      .getAllByRole('listitem')
      .map((li) => within(li).getByText(/Comidas|Mercado|Ocio/).textContent);
    expect(names).toEqual(['Comidas', 'Mercado']);
  });

  it('cada uno lleva lo consumido en el mes contable frente al tope de ese mes', () => {
    renderView();
    const comidas = screen.getAllByRole('listitem')[0]!;
    // 120.000 de diciembre (no los 50.000 de noviembre) sobre el tope de este mes, 900.000.
    expect(comidas.textContent?.replace(/\s/g, ' ')).toContain('$ 120.000 de $ 900.000');
  });

  it('"Editar tope" guarda el tope solo de este mes', async () => {
    renderView();
    fireEvent.click(
      within(screen.getAllByRole('listitem')[0]!).getByRole('button', { name: 'Editar tope' }),
    );
    const modal = screen.getByRole('dialog', { name: 'Editar tope: Comidas' });
    fireEvent.change(within(modal).getByPlaceholderText('Tope del mes (COP)'), {
      target: { value: '700000' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: 'Guardar' }));

    await waitFor(() =>
      expect(repo.setBudgetMonthOverride).toHaveBeenCalledWith(
        'uid-1',
        'b-comidas',
        MONTH,
        700_000,
      ),
    );
  });

  it('"Ya estaba pagado (sin movimiento)" marca el presupuesto en ese mes', () => {
    renderView();
    fireEvent.click(
      within(screen.getAllByRole('listitem')[1]!).getByRole('button', {
        name: 'Ya estaba pagado (sin movimiento)',
      }),
    );
    expect(repo.setBudgetManualPaid).toHaveBeenCalledWith('uid-1', 'b-mercado', MONTH, true);
  });

  it('si no se pudo guardar la marca, lo avisa', async () => {
    repo.setBudgetManualPaid.mockRejectedValueOnce(new Error('sin permiso'));
    renderView();
    fireEvent.click(
      within(screen.getAllByRole('listitem')[1]!).getByRole('button', {
        name: 'Ya estaba pagado (sin movimiento)',
      }),
    );
    await waitFor(() =>
      expect(useToastStore.getState().error?.text).toMatch(/No se pudo guardar el cambio/),
    );
  });
});
