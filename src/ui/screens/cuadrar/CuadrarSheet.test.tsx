import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CuadrarSheet } from './CuadrarSheet';
import { useSessionStore } from '../../../store/sessionStore';
import { useToastStore } from '../../../store/toastStore';
import type { Account, Category, CreditCard, Loan, Transaction } from '../../../domain/types';
import type { CuadrarTarget } from './CuadrarTarget';

// Hoja de Cuadrar (Etapa 2, PR 11): monto real → "faltan / sobran X" → motivo (D5) → Cuadrar. El servicio
// se mockea: aquí se prueba qué pide la hoja y qué le muestra al dueño.

const data = vi.hoisted(() => {
  const lists = {
    accounts: [] as unknown[],
    cards: [] as unknown[],
    loans: [] as unknown[],
    categories: [] as unknown[],
    transactions: [] as unknown[],
  };
  const subscribeWith =
    (key: keyof typeof lists) => (_uid: string, cb: (items: unknown[]) => void) => {
      cb(lists[key]);
      return () => {};
    };
  return { lists, subscribeWith };
});
const service = vi.hoisted(() => ({
  queueCuadre: vi.fn(),
  undoCuadre: vi.fn(),
}));

vi.mock('../../../data/accountRepository', () => ({
  subscribeAccounts: data.subscribeWith('accounts'),
}));
vi.mock('../../../data/cardRepository', () => ({ subscribeCards: data.subscribeWith('cards') }));
vi.mock('../../../data/loanRepository', () => ({ subscribeLoans: data.subscribeWith('loans') }));
vi.mock('../../../data/categoryRepository', () => ({
  ADJUSTMENT_CATEGORY_NAME: 'Ajuste / Reconciliación',
  subscribeCategories: data.subscribeWith('categories'),
}));
vi.mock('../../../data/transactionRepository', () => ({
  subscribeTransactions: data.subscribeWith('transactions'),
}));
vi.mock('../../../data/cuadreService', () => {
  class CuadreStaleError extends Error {}
  return { ...service, CuadreStaleError };
});
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));
const rateTable = vi.hoisted(() => ({ available: true }));
vi.mock('../../hooks/useUsdRateTable', () => ({
  useUsdRateTable: () => ({
    table: rateTable.available
      ? { rates: { USD: 1, COP: 4000 }, date: '2026-12-10', source: 'test' }
      : null,
    loading: false,
  }),
}));

const account = {
  id: 'acc-1',
  name: 'Nequi',
  type: 'savings',
  initialBalance: 800_000,
  cachedBalance: 800_000,
  foreignCurrency: null,
  foreignAmount: null,
  archived: false,
} as unknown as Account;
const card = {
  id: 'tc',
  name: 'TC Davivienda',
  initialDebt: 500_000,
  cachedDebt: 500_000,
  foreignDebts: {},
  archived: false,
} as unknown as CreditCard;
const loan = {
  id: 'carro',
  name: 'Crédito carro',
  seedBalance: 20_000_000,
  cachedBalance: 20_000_000,
  archived: false,
} as unknown as Loan;
const category = (id: string, name: string, isSystem = false) =>
  ({ id, name, icon: '•', isSystem, archived: false }) as unknown as Category;

const onClose = vi.fn();
const renderSheet = (target: CuadrarTarget) =>
  render(
    <MemoryRouter>
      <CuadrarSheet target={target} onClose={onClose} />
    </MemoryRouter>,
  );

const typeAmount = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  rateTable.available = true;
  data.lists.accounts = [account];
  data.lists.cards = [card];
  data.lists.loans = [loan];
  data.lists.categories = [
    category('cat-comidas', 'Comidas'),
    category('cat-otros', 'Otros'),
    category('cat-ajuste', 'Ajuste / Reconciliación', true),
    category('cat-banco', 'Costos del banco', true),
  ];
  data.lists.transactions = [] as Transaction[];
  service.queueCuadre.mockResolvedValue({
    entity: { kind: 'account', id: 'acc-1' },
    transactionId: 't1',
    previousCuadradaAt: null,
    synced: Promise.resolve(),
  });
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
    status: 'authenticated',
  });
  useToastStore.setState({ toast: null, error: null });
});

describe('CuadrarSheet', () => {
  it('pregunta cuánto hay de verdad y, si falta plata, ofrece los motivos de una cuenta', () => {
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    expect(screen.getByText('Cuadrar Nequi')).toBeInTheDocument();
    expect(screen.getByText('La app dice $ 800.000. ¿Cuánto hay de verdad?')).toBeInTheDocument();

    typeAmount('Saldo real (COP)', '795800');
    expect(screen.getByText('Faltan $ 4.200')).toBeInTheDocument();
    const reasons = screen.getAllByRole('radio').map((r) => r.textContent);
    expect(reasons).toEqual([
      'Un gasto que no anoté',
      'Comisión, 4x1000 o cuota de manejo',
      'No sé',
    ]);
    // Sin motivo no se cuadra.
    expect(screen.getByRole('button', { name: 'Cuadrar' })).toBeDisabled();
  });

  it('cuadra con el motivo elegido, sin esperar al servidor, y avisa con Deshacer', async () => {
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    typeAmount('Saldo real (COP)', '795800');
    fireEvent.click(screen.getByRole('radio', { name: 'Comisión, 4x1000 o cuota de manejo' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cuadrar' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(service.queueCuadre).toHaveBeenCalledWith('u1', {
      entity: { kind: 'account', id: 'acc-1' },
      currency: null,
      shownRegistered: 800_000,
      real: 795_800,
      reason: 'bank_cost',
      rateToCop: null,
      categories: { adjustment: 'cat-ajuste', bankCosts: 'cat-banco' },
      expenseCategoryId: null,
      note: '',
    });
    const toast = useToastStore.getState().toast;
    expect(toast?.text).toMatch(/^Cuadrada · \$\s4\.200 quedó registrado$/); // formatCop usa espacio duro
    expect(toast?.undo).toBeTypeOf('function');
  });

  it('Deshacer desde el aviso deshace el cuadre y lo confirma, sin errores', async () => {
    service.undoCuadre.mockResolvedValue({ synced: Promise.resolve() });
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    typeAmount('Saldo real (COP)', '795800');
    fireEvent.click(screen.getByRole('radio', { name: 'No sé' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cuadrar' }));
    await waitFor(() => expect(useToastStore.getState().toast?.undo).toBeTypeOf('function'));

    useToastStore.getState().toast!.undo!();
    await waitFor(() => expect(useToastStore.getState().toast?.text).toBe('Cuadre deshecho'));
    expect(service.undoCuadre).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ transactionId: 't1' }),
    );
    expect(useToastStore.getState().error).toBeNull();
  });

  it('"Un gasto que no anoté" pide la categoría, con Otros por defecto', async () => {
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    typeAmount('Saldo real (COP)', '790000');
    fireEvent.click(screen.getByRole('radio', { name: 'Un gasto que no anoté' }));
    expect(screen.getByLabelText('Categoría del gasto')).toHaveValue('cat-otros');
    fireEvent.change(screen.getByLabelText('Categoría del gasto'), {
      target: { value: 'cat-comidas' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cuadrar' }));
    await waitFor(() => expect(service.queueCuadre).toHaveBeenCalled());
    expect(service.queueCuadre.mock.calls[0]![1]).toMatchObject({
      reason: 'unrecorded_expense',
      expenseCategoryId: 'cat-comidas',
    });
  });

  it('"No sé" avisa cuánto quedó sin explicar', async () => {
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    typeAmount('Saldo real (COP)', '812345');
    expect(screen.getByText('Sobran $ 12.345')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'No sé' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cuadrar' }));
    await waitFor(() =>
      expect(useToastStore.getState().toast?.text).toMatch(/^Cuadrada · \$\s12\.345 sin explicar$/),
    );
  });

  it('sin diferencia dice "Cuadra perfecto" y "Listo" solo marca el cuadre', async () => {
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    typeAmount('Saldo real (COP)', '800000');
    expect(screen.getByText('Cuadra perfecto ✓')).toBeInTheDocument();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(service.queueCuadre.mock.calls[0]![1]).toMatchObject({ reason: null, real: 800_000 });
    expect(useToastStore.getState().toast?.text).toBe('Nequi cuadrada');
  });

  it('sin la tasa del día, una cuenta en dólares que cuadra perfecto se confirma igual', async () => {
    rateTable.available = false;
    data.lists.accounts = [
      { ...account, id: 'usd', name: 'Global66', foreignCurrency: 'USD', foreignAmount: 100 },
    ];
    renderSheet({ kind: 'account', id: 'usd', name: 'Global66' });
    typeAmount('Saldo real (USD)', '100');
    expect(screen.getByText('Cuadra perfecto ✓')).toBeInTheDocument();
    expect(screen.queryByText(/Sin la tasa del día/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Listo' })).toBeEnabled();

    // Con diferencia sí hace falta la tasa: avisa y no deja confirmar.
    typeAmount('Saldo real (USD)', '90');
    fireEvent.click(screen.getByRole('radio', { name: 'No sé' }));
    expect(screen.getByText(/Sin la tasa del día para USD/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cuadrar' })).toBeDisabled();
  });

  it('en una tarjeta habla de deuda y ofrece devolución si debes menos', () => {
    renderSheet({ kind: 'card', id: 'tc', name: 'TC Davivienda' });
    expect(
      screen.getByText('La app dice que debes $ 500.000. ¿Cuánto debes de verdad?'),
    ).toBeInTheDocument();
    typeAmount('Deuda real (COP)', '480000');
    expect(screen.getByText('Debes $ 20.000 menos')).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'Una devolución o cashback',
      'No sé',
    ]);
  });

  it('en un crédito en el que debes más ofrece intereses y seguros', () => {
    renderSheet({ kind: 'loan', id: 'carro', name: 'Crédito carro' });
    typeAmount('Deuda real (COP)', '20180000');
    expect(screen.getByText('Debes $ 180.000 más')).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'Intereses y seguros',
      'No sé',
    ]);
  });

  it('si los movimientos no cuadran con el saldo guardado, ofrece Recalcular antes (D15)', () => {
    data.lists.accounts = [{ ...account, cachedBalance: 790_000 }];
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    expect(screen.getByRole('status')).toHaveTextContent(/no coinciden con su saldo guardado/);
    expect(screen.getByRole('button', { name: 'Ir a Recalcular saldos' })).toBeInTheDocument();
  });

  it('si el servicio no puede cuadrar, muestra el error y no se cierra', async () => {
    service.queueCuadre.mockRejectedValue(new Error('El saldo cambió mientras cuadrabas.'));
    renderSheet({ kind: 'account', id: 'acc-1', name: 'Nequi' });
    typeAmount('Saldo real (COP)', '700000');
    fireEvent.click(screen.getByRole('radio', { name: 'No sé' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cuadrar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/El saldo cambió/);
    expect(onClose).not.toHaveBeenCalled();
  });
});
