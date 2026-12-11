import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { TransactionForm } from './TransactionForm';
import { useSessionStore } from '../../store/sessionStore';
import { useEntryPrefsStore } from '../../store/entryPrefsStore';
import { useToastStore } from '../../store/toastStore';
import { formatCop } from '../../lib/currency';
import { track } from '../../data/usageTracker';
import {
  queueTransaction,
  queueTransactionDelete,
  queueTransactionEdit,
} from '../../data/transactionService';
import type {
  Account,
  Category,
  CreditCard,
  Loan,
  Transaction,
  TransactionDraft,
} from '../../domain/types';

// Mockeamos repos y servicio: el form no debe tocar Firestore en tests (§13.2).
const sampleAccount = {
  id: 'acc-1',
  name: 'Bancolombia',
  archived: false,
} as unknown as Account;

// Cuentas en divisa: sus movimientos se capturan en USD (decisión 2026-07-09).
const usdAccount = {
  id: 'acc-usd',
  name: 'Global66',
  archived: false,
  foreignCurrency: 'USD',
  foreignAmount: 12782,
} as unknown as Account;

const usdAccount2 = {
  id: 'acc-usd-2',
  name: 'Wise',
  archived: false,
  foreignCurrency: 'USD',
  foreignAmount: 500,
} as unknown as Account;

const sampleCategory = {
  id: 'cat-1',
  name: 'Comidas',
  icon: '🍔',
  archived: false,
  isSystem: false,
} as unknown as Category;

// Cuenta en divisa ARCHIVADA: sus movimientos viejos se siguen editando (causa E de la Etapa 2).
const archivedUsdAccount = {
  id: 'acc-usd-old',
  name: 'Payoneer',
  archived: true,
  foreignCurrency: 'USD',
  foreignAmount: 0,
} as unknown as Account;

// `deliver: false` deja las cuentas "cargando" (la suscripción aún no responde).
const accountsFeed = vi.hoisted(() => ({ deliver: true }));
vi.mock('../../data/accountRepository', () => ({
  subscribeAccounts: (_uid: string, cb: (items: Account[]) => void) => {
    if (accountsFeed.deliver) cb([sampleAccount, usdAccount, usdAccount2, archivedUsdAccount]);
    return () => {};
  },
}));
// Tabla de tasas fija: 1 USD = 4.000 COP (sin red en tests).
vi.mock('../hooks/useUsdRateTable', () => ({
  useUsdRateTable: () => ({
    table: { rates: { USD: 1, COP: 4000 }, date: '2026-07-07', source: 'exchangerate-api' },
    loading: false,
  }),
}));
// Cualquier tarjeta puede registrar un gasto en cualquier moneda (tarjeta multimoneda, 2026-07-07).
const card = {
  id: 'tc-1',
  name: 'TC Global',
  archived: false,
  creditLimit: 10_000_000,
  cachedDebt: 0,
  foreignDebts: {},
} as unknown as CreditCard;
// Tarjeta con deuda en dólares: un abono puede ir a esa deuda (Etapa 2, PR 7, D3).
const usdDebtCard = {
  id: 'tc-usd',
  name: 'TC Davivienda',
  archived: false,
  creditLimit: 10_000_000,
  cachedDebt: 300_000,
  foreignDebts: { USD: 200 },
} as unknown as CreditCard;
// `deliver: false` deja las tarjetas "cargando".
const cardsFeed = vi.hoisted(() => ({ deliver: true }));
vi.mock('../../data/cardRepository', () => ({
  subscribeCards: (_uid: string, cb: (items: unknown[]) => void) => {
    if (cardsFeed.deliver) cb([card, usdDebtCard]);
    return () => {};
  },
}));
// Créditos (vacío por defecto): los tests de intereses y seguro (Etapa 2, PR 9) ponen uno.
const loansFeed = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../../data/loanRepository', () => ({
  subscribeLoans: (_uid: string, cb: (items: unknown[]) => void) => {
    cb(loansFeed.items);
    return () => {};
  },
}));
vi.mock('../../data/categoryRepository', () => ({
  subscribeCategories: (_uid: string, cb: (items: Category[]) => void) => {
    cb([sampleCategory]);
    return () => {};
  },
}));
// Presupuestos activos (vacío por defecto): con alguno, un ingreso ofrece "Aumentar presupuestos".
const budgetsFeed = vi.hoisted(() => ({ items: [] as unknown[] }));
vi.mock('../../data/budgetRepository', () => ({
  subscribeBudgets: (_uid: string, cb: (items: unknown[]) => void) => {
    cb(budgetsFeed.items);
    return () => {};
  },
}));
vi.mock('../../data/transactionService', () => ({
  queueTransaction: vi.fn(),
  queueTransactionEdit: vi.fn(async () => ({ synced: Promise.resolve(), touchesBudgets: false })),
  queueTransactionDelete: vi.fn(async () => ({ synced: Promise.resolve() })),
}));
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));

// Guardar NO espera al servidor (§16.1): el servicio devuelve el id al instante y `synced` aparte.
const mockedCreate = vi.mocked(queueTransaction);
const mockedDelete = vi.mocked(queueTransactionDelete);
const queued = (synced: Promise<void> = Promise.resolve()) => ({ id: 'txn-1', synced });

beforeEach(() => {
  mockedCreate.mockReset();
  mockedCreate.mockReturnValue(queued());
  mockedDelete.mockClear();
  vi.mocked(queueTransactionEdit).mockClear();
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
    status: 'authenticated',
  });
  useEntryPrefsStore.setState({ refsByType: {} });
  useToastStore.setState({ toast: null, error: null });
  accountsFeed.deliver = true;
  cardsFeed.deliver = true;
  budgetsFeed.items = [];
  loansFeed.items = [];
});

// Pago de un fijo ya registrado (para los tests de edición).
const luzPayment = {
  id: 'txn-fijo',
  type: 'expense',
  amount: 230_000,
  concept: 'Luz',
  categoryId: 'cat-1',
  source: { kind: 'account', id: 'acc-1' },
  destination: null,
  adjustmentDirection: null,
  tags: [],
  note: null,
  fixedMonthlyId: 'fx-luz',
  periodMonth: '2026-11',
  date: { toDate: () => new Date(2026, 11, 3, 12) },
} as unknown as Transaction;

const fillAmount = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText('0'), { target: { value } });

describe('TransactionForm', () => {
  it('abre en gasto y guarda con monto + categoría + medio (flujo cero fricción, §5.4)', async () => {
    render(<TransactionForm onDone={vi.fn()} />);

    fillAmount('25000');
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.type).toBe('expense');
    expect(draft.amount).toBe(25_000);
    expect(draft.categoryId).toBe('cat-1');
    expect(draft.source).toEqual({ kind: 'account', id: 'acc-1' });
    expect(draft.concept).toBe('Comidas'); // concepto por defecto = la categoría (§5.4)
  });

  it('rechaza un gasto sin categoría con mensaje visible y NO guarda (§11)', async () => {
    render(<TransactionForm onDone={vi.fn()} />);

    fillAmount('10000');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Elige una categoría.')).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('con la fecha vacía no guarda y pide elegirla (antes quedaba en el año 1900)', async () => {
    const { container } = render(<TransactionForm onDone={vi.fn()} />);

    fillAmount('25000');
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fireEvent.change(container.querySelector('[data-field="date"]')!, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByText('Elige la fecha del movimiento.')).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('prellena el medio de pago con el del último gasto (§5.4)', () => {
    useEntryPrefsStore.setState({
      refsByType: { expense: { source: { kind: 'account', id: 'acc-1' }, destination: null } },
    });
    render(<TransactionForm onDone={vi.fn()} />);
    expect(screen.getByRole('combobox')).toHaveValue('account:acc-1');
  });

  it('tras anotar un ingreso, el siguiente movimiento abre en gasto con el medio del último gasto', async () => {
    const onDone = vi.fn();
    const first = render(<TransactionForm onDone={onDone} />);
    // Gasto con la tarjeta e ingreso a una cuenta: medios distintos, para notar si se mezclan.
    fillAmount('25000');
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByLabelText('Medio de pago'), { target: { value: 'card:tc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
    expect(screen.getByLabelText('Entra a')).toHaveValue(''); // nada recordado aún para ingresos
    fillAmount('100000');
    fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'account:acc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(2));
    expect(mockedCreate.mock.calls[1]![1].type).toBe('income');
    first.unmount();

    render(<TransactionForm onDone={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Comidas/ })).toBeInTheDocument(); // abrió en gasto
    expect(screen.getByLabelText('Medio de pago')).toHaveValue('card:tc-1');
    // Y al pasar a ingreso, propone la cuenta a la que entró el último ingreso.
    fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
    expect(screen.getByLabelText('Entra a')).toHaveValue('account:acc-1');
  });

  it('un medio recordado que ya no está activo cuenta como sin elegir y no se guarda ahí', async () => {
    // El último gasto salió de una cuenta que después se archivó (no está entre las activas).
    useEntryPrefsStore.setState({
      refsByType: {
        expense: { source: { kind: 'account', id: 'acc-archivada' }, destination: null },
      },
    });
    render(<TransactionForm onDone={vi.fn()} />);
    expect(screen.getByRole('combobox')).toHaveValue('');

    fillAmount('9500');
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('volver a tocar el tipo activo no pisa el medio elegido a mano', () => {
    useEntryPrefsStore.setState({
      refsByType: { expense: { source: { kind: 'account', id: 'acc-1' }, destination: null } },
    });
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Medio de pago'), { target: { value: 'card:tc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Gasto' }));
    expect(screen.getByLabelText('Medio de pago')).toHaveValue('card:tc-1');
  });

  it('guarda sin esperar al servidor: cierra aunque la sincronización siga pendiente', async () => {
    mockedCreate.mockReturnValueOnce(queued(new Promise(() => {}))); // nunca confirma (sin red)
    const onDone = vi.fn();
    render(<TransactionForm onDone={onDone} />);

    fillAmount('9500');
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('confirma con un aviso y "Deshacer" borra el movimiento recién creado', async () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fillAmount('9500');
    fireEvent.change(screen.getByPlaceholderText('Concepto (opcional)'), {
      target: { value: 'Café' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(useToastStore.getState().toast).not.toBeNull());
    const toast = useToastStore.getState().toast!;
    expect(toast.text).toBe(`Guardado · Café ${formatCop(9_500)}`);
    toast.undo!();
    await vi.waitFor(() => expect(mockedDelete).toHaveBeenCalledWith('u1', 'txn-1'));
  });

  it('si el servidor rechaza después, avisa con un error', async () => {
    mockedCreate.mockReturnValueOnce(queued(Promise.reject(new Error('permission-denied'))));
    render(<TransactionForm onDone={vi.fn()} />);
    fillAmount('9500');
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(useToastStore.getState().error).not.toBeNull());
    // El "Guardado · …" sigue ahí: el error no lo reemplaza ni al revés.
    expect(useToastStore.getState().toast?.text).toContain('Guardado');
  });

  it('un ingreso a una cuenta en divisa se captura en USD y guarda el COP convertido', async () => {
    render(<TransactionForm onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-usd' } });
    // Con la cuenta USD elegida, el monto se pide en USD (input decimal).
    expect(screen.getByText('Monto (USD)')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '100,5' } });
    expect(screen.getByText(/con la tasa del día/)).toBeInTheDocument(); // ≈ COP visible
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.type).toBe('income');
    expect(draft.amount).toBe(402_000); // 100.5 USD × 4.000
    expect(draft.foreignCurrency).toBe('USD');
    expect(draft.foreignAmount).toBe(100.5);
    expect(draft.destination).toEqual({ kind: 'account', id: 'acc-usd' });
  });

  it('un ingreso a una cuenta COP no lleva campos de divisa', async () => {
    render(<TransactionForm onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fillAmount('50000');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.amount).toBe(50_000);
    expect(draft.foreignCurrency).toBeNull();
    expect(draft.foreignAmount).toBeNull();
  });

  it('un gasto DESDE una cuenta en divisa se captura en USD y guarda el COP convertido', async () => {
    render(<TransactionForm onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-usd' } });
    expect(screen.getByText('Monto (USD)')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '52,1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.type).toBe('expense');
    expect(draft.amount).toBe(208_400); // 52.1 USD × 4.000
    expect(draft.foreignCurrency).toBe('USD');
    expect(draft.foreignAmount).toBe(52.1);
    expect(draft.source).toEqual({ kind: 'account', id: 'acc-usd' });
  });

  it('con cuenta COP el monto sigue en COP (sin selector de moneda)', () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    expect(screen.getByText('Monto (COP)')).toBeInTheDocument();
    expect(screen.queryByText('Moneda del gasto')).not.toBeInTheDocument();
  });

  it('gasto con tarjeta eligiendo USD: guarda el gasto en esa moneda', async () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ })); // categoría requerida
    fireEvent.change(screen.getByRole('combobox', { name: /Medio de pago/ }), {
      target: { value: 'card:tc-1' },
    });
    // Con tarjeta aparece el selector de moneda; por defecto COP.
    expect(screen.getByText('Monto (COP)')).toBeInTheDocument();
    // Elegir USD → el monto se pide en esa moneda.
    fireEvent.change(screen.getByRole('combobox', { name: /Moneda del gasto/ }), {
      target: { value: 'USD' },
    });
    expect(screen.getByText('Monto (USD)')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '52.1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.type).toBe('expense');
    expect(draft.amount).toBe(208_400); // 52.1 USD × 4.000 (para el Registro/reportes)
    expect(draft.foreignCurrency).toBe('USD');
    expect(draft.foreignAmount).toBe(52.1);
    expect(draft.source).toEqual({ kind: 'card', id: 'tc-1' });
  });

  it('el abono a deuda NO ofrece cuentas en divisa como origen', () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Abono' }));
    const sourceSelect = screen.getAllByRole('combobox')[0] as HTMLSelectElement;
    const values = Array.from(sourceSelect.options).map((o) => o.value);
    expect(values).toContain('account:acc-1');
    expect(values).not.toContain('account:acc-usd');
    expect(screen.getByText(/los abonos salen de una cuenta en pesos/i)).toBeInTheDocument();
  });

  it('transferencia: el destino ofrece todas las cuentas menos el origen (permite cross-moneda)', () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
    const [sourceSelect, destSelect] = screen.getAllByRole('combobox') as HTMLSelectElement[];

    // Origen USD → destino ofrece la otra USD y también la COP (cambio de moneda permitido);
    // no se ofrece a sí misma.
    fireEvent.change(sourceSelect!, { target: { value: 'account:acc-usd' } });
    const destValues = Array.from(destSelect!.options).map((o) => o.value);
    expect(destValues).toContain('account:acc-usd-2');
    expect(destValues).toContain('account:acc-1');
    expect(destValues).not.toContain('account:acc-usd');
  });

  it('transferencia USD↔USD: un monto en USD, COP convertido y campos foreign', async () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
    const [sourceSelect, destSelect] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    fireEvent.change(sourceSelect!, { target: { value: 'account:acc-usd' } });
    fireEvent.change(destSelect!, { target: { value: 'account:acc-usd-2' } });
    expect(screen.getByText('Monto (USD)')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.type).toBe('transfer');
    expect(draft.amount).toBe(800_000); // 200 USD × 4.000
    expect(draft.foreignCurrency).toBe('USD');
    expect(draft.foreignAmount).toBe(200);
    expect(draft.source).toEqual({ kind: 'account', id: 'acc-usd' });
    expect(draft.destination).toEqual({ kind: 'account', id: 'acc-usd-2' });
  });

  it('transferencia entre monedas distintas: NO limpia el destino y pide los dos montos por lado', () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
    const [sourceSelect, destSelect] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    fireEvent.change(sourceSelect!, { target: { value: 'account:acc-usd' } });
    fireEvent.change(destSelect!, { target: { value: 'account:acc-1' } });
    // El destino se conserva (cross-moneda permitido) y aparecen los dos campos manuales por lado.
    expect(destSelect!.value).toBe('account:acc-1');
    expect(screen.getByText(/Sale de Global66 \(USD\)/)).toBeInTheDocument();
    expect(screen.getByText(/Entra a Bancolombia \(COP\)/)).toBeInTheDocument();
  });

  it('transferencia cross-moneda USD→COP: guarda montos por lado (el COP real ancla neto cero)', async () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
    const [sourceSelect, destSelect] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    fireEvent.change(sourceSelect!, { target: { value: 'account:acc-usd' } });
    fireEvent.change(destSelect!, { target: { value: 'account:acc-1' } });
    const [outInput, inInput] = screen.getAllByPlaceholderText('0') as HTMLInputElement[];
    fireEvent.change(outInput!, { target: { value: '2000' } }); // 2.000 USD salen de Global66
    fireEvent.change(inInput!, { target: { value: '6832900' } }); // 6.832.900 COP entran a Bancolombia
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.type).toBe('transfer');
    // El COP real de la operación (lo que ENTRA) ancla ambas patas → ledger COP neto cero.
    expect(draft.amount).toBe(6_832_900);
    expect(draft.destinationAmount).toBe(6_832_900);
    expect(draft.foreignCurrency).toBe('USD');
    expect(draft.foreignAmount).toBe(2000);
    expect(draft.destinationForeignCurrency).toBeNull();
    expect(draft.destinationForeignAmount).toBeNull();
    expect(draft.source).toEqual({ kind: 'account', id: 'acc-usd' });
    expect(draft.destination).toEqual({ kind: 'account', id: 'acc-1' });
  });

  it('transferencia cross-moneda COP→USD: la divisa recibida se guarda en la pata de destino', async () => {
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
    const [sourceSelect, destSelect] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    fireEvent.change(sourceSelect!, { target: { value: 'account:acc-1' } });
    fireEvent.change(destSelect!, { target: { value: 'account:acc-usd' } });
    const [outInput, inInput] = screen.getAllByPlaceholderText('0') as HTMLInputElement[];
    fireEvent.change(outInput!, { target: { value: '7000000' } }); // 7.000.000 COP salen de Bancolombia
    fireEvent.change(inInput!, { target: { value: '1750' } }); // 1.750 USD entran a Global66
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
    expect(draft.amount).toBe(7_000_000);
    expect(draft.destinationAmount).toBe(7_000_000);
    expect(draft.foreignCurrency).toBeNull();
    expect(draft.foreignAmount).toBeNull();
    expect(draft.destinationForeignCurrency).toBe('USD');
    expect(draft.destinationForeignAmount).toBe(1750);
  });

  it('ingreso en divisa sin monto: error visible y no guarda', async () => {
    render(<TransactionForm onDone={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-usd' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ingresa el monto en USD');
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('editar el pago de un fijo conserva su enlace al fijo y su mes contable', async () => {
    render(<TransactionForm existing={luzPayment} onDone={vi.fn()} />);

    fillAmount('215000');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    const mockedEdit = vi.mocked(queueTransactionEdit);
    await vi.waitFor(() => expect(mockedEdit).toHaveBeenCalledTimes(1));
    const draft = mockedEdit.mock.calls[0]![2];
    expect(draft.amount).toBe(215_000);
    expect(draft.fixedMonthlyId).toBe('fx-luz');
    expect(draft.periodMonth).toBe('2026-11');
  });

  // Etapa 2, PR 11 (decisión del dueño): un movimiento de un cuadre se edita en monto, fecha y nota;
  // tipo, cuenta y motivo quedan fijos.
  it('editar el costo del banco de un cuadre de un crédito deja fijos el tipo, el crédito y el motivo', async () => {
    loansFeed.items = [{ id: 'carro', name: 'Crédito carro', archived: false }];
    const bankCost = {
      ...luzPayment,
      id: 'txn-cuadre',
      concept: 'Costos del banco',
      amount: 150_000,
      categoryId: 'cat-banco',
      source: { kind: 'loan', id: 'carro' },
      fixedMonthlyId: null,
      periodMonth: null,
      cuadre: 'bank_cost',
    } as unknown as Transaction;
    render(<TransactionForm existing={bankCost} onDone={vi.fn()} />);

    expect(screen.getByText('Cuadre · Intereses y seguros')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ingreso' })).not.toBeInTheDocument();
    expect(screen.getByText('Categoría: Costos del banco')).toBeInTheDocument();
    expect(screen.getByText('Crédito carro')).toBeInTheDocument();
    expect(screen.queryByLabelText('Medio de pago')).not.toBeInTheDocument();
    // Tampoco el concepto ni la marca de antojo: solo monto, fecha y nota.
    expect(screen.queryByPlaceholderText('Concepto (opcional)')).not.toBeInTheDocument();
    expect(screen.queryByText(/Marcar como antojo/)).not.toBeInTheDocument();

    fillAmount('120000');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    const mockedEdit = vi.mocked(queueTransactionEdit);
    await vi.waitFor(() => expect(mockedEdit).toHaveBeenCalledTimes(1));
    expect(mockedEdit.mock.calls[0]![2]).toMatchObject({
      type: 'expense',
      amount: 120_000,
      categoryId: 'cat-banco',
      source: { kind: 'loan', id: 'carro' },
      cuadre: 'bank_cost',
      concept: 'Costos del banco',
      tags: [],
    });
  });

  it('editar un "Gasto que no anoté" de un cuadre deja cambiar su categoría', async () => {
    const unrecorded = {
      ...luzPayment,
      id: 'txn-cuadre-2',
      concept: 'Gasto que no anoté',
      fixedMonthlyId: null,
      periodMonth: null,
      categoryId: 'cat-otro',
      cuadre: 'unrecorded_expense',
    } as unknown as Transaction;
    render(<TransactionForm existing={unrecorded} onDone={vi.fn()} />);
    expect(screen.getByText('Cuadre · Un gasto que no anoté')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(sampleCategory.name) }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    const mockedEdit = vi.mocked(queueTransactionEdit);
    await vi.waitFor(() => expect(mockedEdit).toHaveBeenCalledTimes(1));
    expect(mockedEdit.mock.calls[0]![2]).toMatchObject({
      categoryId: sampleCategory.id,
      concept: 'Gasto que no anoté',
      cuadre: 'unrecorded_expense',
    });
  });

  it('editar un ingreso de un cuadre muestra a qué cuenta entra, sin selector', () => {
    const income = {
      ...luzPayment,
      id: 'txn-cuadre-3',
      type: 'income',
      concept: 'Ingreso o rendimiento',
      categoryId: null,
      source: null,
      destination: { kind: 'account', id: sampleAccount.id },
      fixedMonthlyId: null,
      periodMonth: null,
      cuadre: 'income',
    } as unknown as Transaction;
    render(<TransactionForm existing={income} onDone={vi.fn()} />);
    expect(screen.getByText('Cuadre · Un ingreso o rendimiento')).toBeInTheDocument();
    expect(screen.getByText(sampleAccount.name)).toBeInTheDocument();
    expect(screen.queryByText('Entra a', { selector: 'span' })).not.toBeInTheDocument();
  });

  it('editar sin red un gasto no bloquea el formulario', async () => {
    vi.mocked(queueTransactionEdit).mockResolvedValueOnce({
      synced: new Promise(() => {}), // nunca confirma (sin red)
      touchesBudgets: false,
    });
    const onDone = vi.fn();
    render(<TransactionForm existing={luzPayment} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('si la edición toca aumentos de presupuesto, espera la confirmación del servidor', async () => {
    let confirm!: () => void;
    vi.mocked(queueTransactionEdit).mockResolvedValueOnce({
      synced: new Promise<void>((resolve) => {
        confirm = resolve;
      }),
      touchesBudgets: true,
    });
    const onDone = vi.fn();
    render(<TransactionForm existing={luzPayment} onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

    await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(onDone).not.toHaveBeenCalled();
    confirm();
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  });

  it('si el guardado falla, muestra el error y no cierra el form', async () => {
    mockedCreate.mockImplementationOnce(() => {
      throw new Error('no se pudo aplicar');
    });
    const onDone = vi.fn();
    render(<TransactionForm onDone={onDone} />);

    fillAmount('10000');
    fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    // No fijamos el texto exacto (cambia con el manejo de errores): basta el rol de alerta.
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });

  describe('desde "Más opciones" de Anotar (prefill)', () => {
    const prefill = {
      type: 'expense' as const,
      amount: '9000',
      concept: 'Café de la tarde',
      categoryId: 'cat-1',
      source: { kind: 'account' as const, id: 'acc-1' },
      destination: null,
      date: '2026-12-03',
      hormiga: true,
    };

    it('arranca con lo que ya se había escrito y lo guarda', async () => {
      render(<TransactionForm prefill={prefill} onDone={vi.fn()} />);
      expect(screen.getByPlaceholderText('0')).toHaveValue('9.000');
      expect(screen.getByRole('combobox')).toHaveValue('account:acc-1');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft).toMatchObject({
        type: 'expense',
        amount: 9_000,
        concept: 'Café de la tarde',
        categoryId: 'cat-1',
        source: { kind: 'account', id: 'acc-1' },
        tags: ['hormiga'],
      });
      expect(draft.date.toDate().getDate()).toBe(3);
    });

    it('un medio que Anotar no ofrecía (cuenta en divisa) se propone desde lo recordado', () => {
      useEntryPrefsStore.setState({
        refsByType: { income: { source: null, destination: { kind: 'account', id: 'acc-usd' } } },
      });
      render(
        <TransactionForm
          prefill={{ ...prefill, type: 'income', categoryId: null, source: null, hormiga: false }}
          onDone={vi.fn()}
        />,
      );
      expect(screen.getByRole('combobox')).toHaveValue('account:acc-usd');
      expect(screen.getByText('Monto (USD)')).toBeInTheDocument();
    });

    it('se mide aparte de la línea base (surface "mas_opciones")', () => {
      vi.mocked(track).mockClear();
      render(<TransactionForm prefill={prefill} onDone={vi.fn()} />);
      expect(track).toHaveBeenCalledWith('capture_open', { mode: 'new', surface: 'mas_opciones' });
    });
  });

  it('un movimiento en divisa no cambia el medio recordado (Anotar solo anota en pesos)', async () => {
    useEntryPrefsStore.setState({
      refsByType: { income: { source: null, destination: { kind: 'account', id: 'acc-1' } } },
    });
    render(<TransactionForm onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-usd' } });
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

    await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
    expect(useEntryPrefsStore.getState().refsByType.income?.destination).toEqual({
      kind: 'account',
      id: 'acc-1',
    });
  });

  // Etapa 2, PR 8 (D4 y D14): una devolución o un cashback se anota como un ingreso que llega a la
  // tarjeta. Baja su deuda; no es plata nueva, así que no sube presupuestos ni se recuerda como el
  // destino habitual de los ingresos.
  describe('devolución o cashback a una tarjeta', () => {
    const startRefund = () => {
      render(<TransactionForm onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
      fillAmount('35000');
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'card:tc-1' } });
    };

    it('un ingreso ofrece las tarjetas además de las cuentas', () => {
      render(<TransactionForm onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
      const select = screen.getByLabelText('Entra a') as HTMLSelectElement;
      const values = Array.from(select.options).map((o) => o.value);
      expect(values).toEqual(expect.arrayContaining(['account:acc-1', 'card:tc-1', 'card:tc-usd']));
    });

    it('guarda un ingreso que llega a la tarjeta, sin aumentos y con "Devolución" de concepto', async () => {
      startRefund();
      expect(screen.getByText(/baja la deuda de la tarjeta/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft).toMatchObject({
        type: 'income',
        amount: 35_000,
        concept: 'Devolución',
        source: null,
        destination: { kind: 'card', id: 'tc-1' },
        categoryId: null,
        budgetBoosts: [],
        foreignCurrency: null,
        foreignAmount: null,
      });
    });

    it('no ofrece aumentar presupuestos, y vuelve a ofrecerlo al elegir una cuenta', () => {
      budgetsFeed.items = [
        { id: 'b-1', categoryId: 'cat-1', monthlyLimit: 400_000, active: true, archived: false },
      ];
      startRefund();
      expect(screen.queryByText(/Aumentar presupuestos/)).toBeNull();
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'account:acc-1' } });
      expect(screen.getByText(/Aumentar presupuestos/)).toBeInTheDocument();
    });

    it('los aumentos que ya se habían agregado no viajan ni bloquean el guardado', async () => {
      budgetsFeed.items = [
        { id: 'b-1', categoryId: 'cat-1', monthlyLimit: 400_000, active: true, archived: false },
      ];
      render(<TransactionForm onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
      fillAmount('35000');
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'account:acc-1' } });
      fireEvent.click(screen.getByRole('button', { name: /Agregar/ }));
      // Un aumento completo (con su presupuesto) y mayor que el ingreso: viajaría si no se soltara, y
      // bloquea guardar mientras el destino sea una cuenta.
      fireEvent.change(screen.getByLabelText('Presupuesto a aumentar'), {
        target: { value: 'b-1' },
      });
      fireEvent.change(screen.getByPlaceholderText('Monto'), { target: { value: '900000' } });
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      expect((mockedCreate.mock.calls[0]![1] as TransactionDraft).budgetBoosts).toEqual([]);
    });

    it('no se recuerda como destino de los ingresos (Anotar solo ofrece cuentas)', async () => {
      useEntryPrefsStore.setState({
        refsByType: { income: { source: null, destination: { kind: 'account', id: 'acc-1' } } },
      });
      const onDone = vi.fn();
      render(<TransactionForm onDone={onDone} />);
      fireEvent.click(screen.getByRole('button', { name: 'Ingreso' }));
      fillAmount('35000');
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(useEntryPrefsStore.getState().refsByType.income?.destination).toEqual({
        kind: 'account',
        id: 'acc-1',
      });
    });

    // Ingreso a una cuenta, ya guardado, con un aumento de presupuesto y sin concepto escrito.
    const boostedIncome = {
      id: 'txn-ingreso',
      type: 'income',
      amount: 500_000,
      concept: 'Ingreso',
      categoryId: null,
      source: null,
      destination: { kind: 'account', id: 'acc-1' },
      adjustmentDirection: null,
      tags: [],
      note: null,
      fixedMonthlyId: null,
      periodMonth: null,
      budgetBoosts: [{ budgetId: 'b-1', month: '2026-11', amount: 100_000 }],
      date: { toDate: () => new Date(2026, 10, 20, 12) },
    } as unknown as Transaction;

    it('editar un ingreso con aumentos y pasarlo a la tarjeta suelta los aumentos', async () => {
      budgetsFeed.items = [
        { id: 'b-1', categoryId: 'cat-1', monthlyLimit: 400_000, active: true, archived: false },
      ];
      render(<TransactionForm existing={boostedIncome} onDone={vi.fn()} />);
      expect(screen.getByLabelText('Presupuesto a aumentar')).toHaveValue('b-1');
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      // Con `[]` el servicio revierte los aumentos viejos y borrarlo después no los revierte doble.
      await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
      const draft = vi.mocked(queueTransactionEdit).mock.calls[0]![2];
      expect(draft.destination).toEqual({ kind: 'card', id: 'tc-1' });
      expect(draft.budgetBoosts).toEqual([]);
    });

    it('el concepto por defecto sigue al destino: "Ingreso" pasa a "Devolución" y al revés', async () => {
      const first = render(<TransactionForm existing={boostedIncome} onDone={vi.fn()} />);
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
      expect(vi.mocked(queueTransactionEdit).mock.calls[0]![2].concept).toBe('Devolución');
      first.unmount();

      const refund = {
        ...boostedIncome,
        concept: 'Devolución',
        destination: { kind: 'card', id: 'tc-1' },
        budgetBoosts: [],
      } as unknown as Transaction;
      render(<TransactionForm existing={refund} onDone={vi.fn()} />);
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'account:acc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(2));
      expect(vi.mocked(queueTransactionEdit).mock.calls[1]![2].concept).toBe('Ingreso');
    });

    it('un concepto escrito por el dueño no se cambia al pasar a la tarjeta', async () => {
      const named = { ...boostedIncome, concept: 'Reembolso Amazon' } as unknown as Transaction;
      render(<TransactionForm existing={named} onDone={vi.fn()} />);
      fireEvent.change(screen.getByLabelText('Entra a'), { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
      expect(vi.mocked(queueTransactionEdit).mock.calls[0]![2].concept).toBe('Reembolso Amazon');
    });

    it('al editar una devolución, "Entra a" muestra su tarjeta', () => {
      const refund = {
        id: 'txn-dev',
        type: 'income',
        amount: 35_000,
        concept: 'Devolución',
        categoryId: null,
        source: null,
        destination: { kind: 'card', id: 'tc-1' },
        adjustmentDirection: null,
        tags: [],
        note: null,
        fixedMonthlyId: null,
        periodMonth: null,
        date: { toDate: () => new Date(2026, 10, 20, 12) },
      } as unknown as Transaction;
      render(<TransactionForm existing={refund} onDone={vi.fn()} />);
      expect(screen.getByLabelText('Entra a')).toHaveValue('card:tc-1');
    });
  });

  // Etapa 2, PR 7 (D3): abonar a la deuda en dólares de una tarjeta. Los pesos que salen de la cuenta
  // van en el monto; los dólares del extracto, en la pata de destino.
  describe('abono a la deuda en dólares de una tarjeta', () => {
    const debtSelect = () => screen.getByRole('combobox', { name: '¿A qué deuda abonas?' });
    const startPayment = (cardValue: string) => {
      render(<TransactionForm onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Abono' }));
      fillAmount('480000');
      const [sourceSelect, destSelect] = screen.getAllByRole('combobox');
      fireEvent.change(sourceSelect!, { target: { value: 'account:acc-1' } });
      fireEvent.change(destSelect!, { target: { value: cardValue } });
    };

    it('solo pregunta a qué deuda si la tarjeta tiene deuda en divisa', () => {
      startPayment('card:tc-1');
      expect(screen.queryByRole('combobox', { name: '¿A qué deuda abonas?' })).toBeNull();
    });

    it('guarda los pesos que salieron y los dólares abonados', async () => {
      startPayment('card:tc-usd');
      fireEvent.change(debtSelect(), { target: { value: 'USD' } });
      expect(screen.getByText('Pesos que salen de la cuenta (COP)')).toBeInTheDocument();
      fireEvent.change(screen.getAllByPlaceholderText('0')[1]!, { target: { value: '120,5' } });
      expect(screen.getByText(/por USD/).textContent).toContain(formatCop(3983));
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft).toMatchObject({
        type: 'debt_payment',
        amount: 480_000,
        source: { kind: 'account', id: 'acc-1' },
        destination: { kind: 'card', id: 'tc-usd' },
        foreignCurrency: null,
        foreignAmount: null,
        destinationForeignCurrency: 'USD',
        destinationForeignAmount: 120.5,
      });
    });

    it('a la deuda en pesos no lleva dólares', async () => {
      startPayment('card:tc-usd');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft.amount).toBe(480_000);
      expect(draft.destinationForeignCurrency).toBeUndefined();
      expect(draft.destinationForeignAmount).toBeUndefined();
    });

    it('sin los dólares abonados no guarda', async () => {
      startPayment('card:tc-usd');
      fireEvent.change(debtSelect(), { target: { value: 'USD' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/cuántos USD abonas/);
      expect(mockedCreate).not.toHaveBeenCalled();
    });

    it('cambiar a una tarjeta sin deuda en dólares lo deja en pesos', async () => {
      startPayment('card:tc-usd');
      fireEvent.change(debtSelect(), { target: { value: 'USD' } });
      fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft.destination).toEqual({ kind: 'card', id: 'tc-1' });
      expect(draft.destinationForeignCurrency).toBeUndefined();
    });

    // Su cuenta (en pesos) y su tarjeta sirven igual para el siguiente abono, también en Anotar.
    it('un abono en dólares también enseña el medio por defecto', async () => {
      startPayment('card:tc-usd');
      fireEvent.change(debtSelect(), { target: { value: 'USD' } });
      fireEvent.change(screen.getAllByPlaceholderText('0')[1]!, { target: { value: '120,5' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() =>
        expect(useEntryPrefsStore.getState().refsByType.debt_payment).toEqual({
          source: { kind: 'account', id: 'acc-1' },
          destination: { kind: 'card', id: 'tc-usd' },
        }),
      );
    });

    // La elección "a la deuda en USD" es de ESA tarjeta en ESE abono: no debe reaparecer sola, con
    // el monto anterior, al volver a la tarjeta o al tipo.
    it('ir a otra tarjeta y volver deja el abono en pesos', async () => {
      startPayment('card:tc-usd');
      fireEvent.change(debtSelect(), { target: { value: 'USD' } });
      fireEvent.change(screen.getAllByPlaceholderText('0')[1]!, { target: { value: '120,5' } });
      const destSelect = () => screen.getAllByRole('combobox')[1]!;
      fireEvent.change(destSelect(), { target: { value: 'card:tc-1' } });
      fireEvent.change(destSelect(), { target: { value: 'card:tc-usd' } });

      expect(debtSelect()).toHaveValue('');
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft.destinationForeignCurrency).toBeUndefined();
      expect(draft.destinationForeignAmount).toBeUndefined();
    });

    it('cambiar de tipo y volver al abono lo deja en pesos', () => {
      startPayment('card:tc-usd');
      fireEvent.change(debtSelect(), { target: { value: 'USD' } });
      fireEvent.change(screen.getAllByPlaceholderText('0')[1]!, { target: { value: '120,5' } });
      fireEvent.click(screen.getByRole('button', { name: 'Gasto' }));
      fireEvent.click(screen.getByRole('button', { name: 'Abono' }));
      fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'card:tc-usd' } });

      expect(debtSelect()).toHaveValue('');
      expect(screen.queryByText('Abonas a la deuda (USD)')).toBeNull();
    });

    // Red de seguridad (pasaba también antes de limpiar la elección): los dólares solo viajan en un
    // abono a una tarjeta que ofrece esa moneda.
    it('pasarlo a gasto no lleva los dólares del abono', async () => {
      startPayment('card:tc-usd');
      fireEvent.change(debtSelect(), { target: { value: 'USD' } });
      fireEvent.change(screen.getAllByPlaceholderText('0')[1]!, { target: { value: '120,5' } });
      fireEvent.click(screen.getByRole('button', { name: 'Gasto' }));
      fireEvent.click(screen.getByRole('button', { name: /Comidas/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft.type).toBe('expense');
      expect(draft.destinationForeignCurrency).toBeUndefined();
      expect(draft.destinationForeignAmount).toBeUndefined();
    });

    describe('al editar', () => {
      const usdPayment = {
        id: 'txn-abono-usd',
        type: 'debt_payment',
        amount: 480_000,
        concept: 'Abono TC',
        categoryId: null,
        source: { kind: 'account', id: 'acc-1' },
        destination: { kind: 'card', id: 'tc-1' },
        adjustmentDirection: null,
        tags: [],
        note: null,
        fixedMonthlyId: null,
        periodMonth: null,
        foreignCurrency: null,
        foreignAmount: null,
        destinationForeignCurrency: 'USD',
        destinationForeignAmount: 120.5,
        date: { toDate: () => new Date(2026, 10, 20, 12) },
      } as unknown as Transaction;
      const editedDraft = () => vi.mocked(queueTransactionEdit).mock.calls[0]![2];

      it('conserva los dólares aunque esa deuda ya esté en cero', async () => {
        // tc-1 no tiene deuda en dólares: la moneda del abono se ofrece igual para poder corregirlo.
        render(<TransactionForm existing={usdPayment} onDone={vi.fn()} />);
        expect(debtSelect()).toHaveValue('USD');
        fireEvent.change(screen.getByPlaceholderText('Nota (opcional)'), {
          target: { value: 'extracto nov' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
        expect(editedDraft()).toMatchObject({
          amount: 480_000,
          destinationForeignCurrency: 'USD',
          destinationForeignAmount: 120.5,
        });
      });

      // Sin las tarjetas no se sabe a qué deuda iba el abono: guardar ahora lo pasaría a la deuda en
      // pesos y devolvería los dólares a la otra, sin aviso.
      it('no deja guardar mientras cargan las tarjetas', () => {
        cardsFeed.deliver = false;
        render(<TransactionForm existing={usdPayment} onDone={vi.fn()} />);
        const save = screen.getByRole('button', { name: 'Guardar cambios' });
        expect(save).toBeDisabled();
        fireEvent.submit(save.closest('form')!);
        expect(queueTransactionEdit).not.toHaveBeenCalled();
      });

      // Al editar, lo que se restaura al volver a la tarjeta o al tipo es lo que el abono YA tenía
      // anotado, no lo que se eligió de paso en esta edición.
      const pesoPayment = {
        ...usdPayment,
        id: 'txn-abono-cop',
        destination: { kind: 'card', id: 'tc-usd' },
        destinationForeignCurrency: null,
        destinationForeignAmount: null,
      } as unknown as Transaction;
      const pickUsd = () => {
        fireEvent.change(debtSelect(), { target: { value: 'USD' } });
        fireEvent.change(screen.getAllByPlaceholderText('0')[1]!, { target: { value: '50' } });
      };
      const destSelect = () => screen.getAllByRole('combobox')[1]!;

      it('un abono en pesos: elegir dólares, ir a otra tarjeta y volver lo deja en pesos', async () => {
        render(<TransactionForm existing={pesoPayment} onDone={vi.fn()} />);
        pickUsd();
        fireEvent.change(destSelect(), { target: { value: 'card:tc-1' } });
        fireEvent.change(destSelect(), { target: { value: 'card:tc-usd' } });

        expect(debtSelect()).toHaveValue('');
        fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
        await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
        expect(editedDraft().destinationForeignCurrency).toBeUndefined();
        expect(editedDraft().destinationForeignAmount).toBeUndefined();
      });

      it('un abono en pesos: elegir dólares, cambiar de tipo y volver lo deja en pesos', () => {
        render(<TransactionForm existing={pesoPayment} onDone={vi.fn()} />);
        pickUsd();
        fireEvent.click(screen.getByRole('button', { name: 'Gasto' }));
        fireEvent.click(screen.getByRole('button', { name: 'Abono' }));

        expect(debtSelect()).toHaveValue('');
      });

      it('un abono en dólares: ir a otra tarjeta y volver recupera los dólares anotados', async () => {
        const onUsdCard = { ...usdPayment, destination: { kind: 'card', id: 'tc-usd' } };
        render(<TransactionForm existing={onUsdCard as Transaction} onDone={vi.fn()} />);
        fireEvent.change(screen.getAllByPlaceholderText('0')[1]!, { target: { value: '999' } });
        fireEvent.change(destSelect(), { target: { value: 'card:tc-1' } });
        fireEvent.change(destSelect(), { target: { value: 'card:tc-usd' } });

        expect(debtSelect()).toHaveValue('USD');
        fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
        await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
        expect(editedDraft()).toMatchObject({
          destinationForeignCurrency: 'USD',
          destinationForeignAmount: 120.5,
        });
      });

      // Red de seguridad (estos dos pasaban también antes de limpiar la elección).
      it('cambiarlo a una tarjeta sin deuda en dólares suelta los dólares', async () => {
        const onUsdCard = { ...usdPayment, destination: { kind: 'card', id: 'tc-usd' } };
        render(<TransactionForm existing={onUsdCard as Transaction} onDone={vi.fn()} />);
        expect(debtSelect()).toHaveValue('USD');
        fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'card:tc-1' } });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
        expect(editedDraft().destination).toEqual({ kind: 'card', id: 'tc-1' });
        expect(editedDraft().destinationForeignCurrency).toBeUndefined();
        expect(editedDraft().destinationForeignAmount).toBeUndefined();
      });

      it('pasarlo a transferencia no lleva los dólares del abono', async () => {
        render(<TransactionForm existing={usdPayment} onDone={vi.fn()} />);
        fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
        fireEvent.change(screen.getAllByRole('combobox')[1]!, {
          target: { value: 'account:acc-usd' },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        // Queda una transferencia entre monedas sin sus dos montos: no se guarda con los del abono.
        await vi.waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
        expect(queueTransactionEdit).not.toHaveBeenCalled();
      });

      it('pasarlo a la deuda en pesos suelta los dólares', async () => {
        render(<TransactionForm existing={usdPayment} onDone={vi.fn()} />);
        fireEvent.change(debtSelect(), { target: { value: '' } });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
        expect(editedDraft().destinationForeignCurrency).toBeUndefined();
        expect(editedDraft().destinationForeignAmount).toBeUndefined();
      });
    });
  });

  // Etapa 2, PR 9 (D1): en un abono a un crédito se separan los intereses y el seguro. La cuenta baja
  // el monto completo; el crédito, solo el capital. Editar el abono debe conservarlos: si no, el
  // crédito bajaría la cuota entera sin aviso.
  describe('abono a un crédito: intereses y seguro', () => {
    const avVillas = { id: 'loan-av', name: 'AV Villas', archived: false } as unknown as Loan;
    const costInput = () => screen.getByLabelText(/Intereses y seguro/);
    const startLoanPayment = () => {
      render(<TransactionForm onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Abono' }));
      fillAmount('1400000');
      const [sourceSelect, destSelect] = screen.getAllByRole('combobox');
      fireEvent.change(sourceSelect!, { target: { value: 'account:acc-1' } });
      fireEvent.change(destSelect!, { target: { value: 'loan:loan-av' } });
    };
    const loanPayment = {
      id: 'txn-cuota-av',
      type: 'debt_payment',
      amount: 1_400_000,
      concept: 'Préstamos AV Villas',
      categoryId: null,
      source: { kind: 'account', id: 'acc-1' },
      destination: { kind: 'loan', id: 'loan-av' },
      adjustmentDirection: null,
      tags: [],
      note: null,
      fixedMonthlyId: 'fx-av',
      periodMonth: '2026-12',
      financeCost: 230_000,
      date: { toDate: () => new Date(2026, 11, 5, 12) },
    } as unknown as Transaction;
    const editedDraft = () => vi.mocked(queueTransactionEdit).mock.calls[0]![2];

    beforeEach(() => {
      loansFeed.items = [avVillas];
    });

    it('solo aparece en un abono a un crédito', () => {
      render(<TransactionForm onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Abono' }));
      expect(screen.queryByLabelText(/Intereses y seguro/)).toBeNull();
      fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'card:tc-1' } });
      expect(screen.queryByLabelText(/Intereses y seguro/)).toBeNull();
      fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'loan:loan-av' } });
      expect(costInput()).toBeInTheDocument();
    });

    it('un abono nuevo guarda los intereses y el seguro escritos y muestra el capital', async () => {
      startLoanPayment();
      expect(costInput()).toHaveValue(''); // un abono suelto suele ir todo a capital
      fireEvent.change(costInput(), { target: { value: '230000' } });
      expect(screen.getByText(/Baja el crédito/).textContent).toContain(formatCop(1_170_000));
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      const draft = mockedCreate.mock.calls[0]![1] as TransactionDraft;
      expect(draft).toMatchObject({
        type: 'debt_payment',
        amount: 1_400_000,
        destination: { kind: 'loan', id: 'loan-av' },
        financeCost: 230_000,
      });
    });

    it('sin intereses, el abono no lleva el campo (todo es capital)', async () => {
      startLoanPayment();
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      expect((mockedCreate.mock.calls[0]![1] as TransactionDraft).financeCost).toBeUndefined();
    });

    it('no guarda intereses mayores que el abono', async () => {
      startLoanPayment();
      fireEvent.change(costInput(), { target: { value: '1500000' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/no pueden superar el abono/);
      expect(mockedCreate).not.toHaveBeenCalled();
    });

    it('pasarlo a una tarjeta o a otro tipo no lleva los intereses', async () => {
      startLoanPayment();
      fireEvent.change(costInput(), { target: { value: '230000' } });
      fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
      await vi.waitFor(() => expect(mockedCreate).toHaveBeenCalledTimes(1));
      expect((mockedCreate.mock.calls[0]![1] as TransactionDraft).financeCost).toBeUndefined();
    });

    it('al editar, conserva los intereses anotados', async () => {
      render(<TransactionForm existing={loanPayment} onDone={vi.fn()} />);
      expect(costInput()).toHaveValue('230.000');
      fireEvent.change(screen.getByPlaceholderText('Nota (opcional)'), {
        target: { value: 'extracto dic' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
      expect(editedDraft()).toMatchObject({ amount: 1_400_000, financeCost: 230_000 });
    });

    it('al editar, corregirlos guarda el valor nuevo; borrarlos los quita', async () => {
      const first = render(<TransactionForm existing={loanPayment} onDone={vi.fn()} />);
      fireEvent.change(costInput(), { target: { value: '215000' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
      expect(editedDraft().financeCost).toBe(215_000);
      first.unmount();

      vi.mocked(queueTransactionEdit).mockClear();
      render(<TransactionForm existing={loanPayment} onDone={vi.fn()} />);
      fireEvent.change(costInput(), { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
      await vi.waitFor(() => expect(queueTransactionEdit).toHaveBeenCalledTimes(1));
      expect(editedDraft().financeCost).toBeUndefined();
    });

    it('al editar, pasarlo a otro crédito empieza sin intereses; volver los recupera', () => {
      loansFeed.items = [
        avVillas,
        { id: 'loan-carro', name: 'Carro', archived: false } as unknown as Loan,
      ];
      render(<TransactionForm existing={loanPayment} onDone={vi.fn()} />);
      const destSelect = () => screen.getAllByRole('combobox')[1]!;
      fireEvent.change(destSelect(), { target: { value: 'loan:loan-carro' } });
      expect(costInput()).toHaveValue('');
      fireEvent.change(destSelect(), { target: { value: 'loan:loan-av' } });
      expect(costInput()).toHaveValue('230.000');
    });
  });

  // Etapa 2, PR 2: cada movimiento en la moneda de su cuenta.
  describe('moneda de la cuenta', () => {
    // Ingreso de 250 USD a una cuenta en dólares que después se archivó.
    const oldUsdIncome = {
      id: 'txn-usd-old',
      type: 'income',
      amount: 1_000_000,
      concept: 'Pago cliente',
      categoryId: null,
      source: null,
      destination: { kind: 'account', id: 'acc-usd-old' },
      adjustmentDirection: null,
      tags: [],
      note: null,
      fixedMonthlyId: null,
      periodMonth: null,
      foreignCurrency: 'USD',
      foreignAmount: 250,
      date: { toDate: () => new Date(2026, 10, 20, 12) },
    } as unknown as Transaction;

    it('editar la nota de un ingreso en USD de una cuenta archivada conserva el monto en dólares', async () => {
      render(<TransactionForm existing={oldUsdIncome} onDone={vi.fn()} />);
      fireEvent.change(screen.getByPlaceholderText('Nota (opcional)'), {
        target: { value: 'factura 12' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      const mockedEdit = vi.mocked(queueTransactionEdit);
      await vi.waitFor(() => expect(mockedEdit).toHaveBeenCalledTimes(1));
      const draft = mockedEdit.mock.calls[0]![2];
      expect(draft.note).toBe('factura 12');
      expect(draft.foreignCurrency).toBe('USD');
      expect(draft.foreignAmount).toBe(250);
    });

    // Antes de la regla se anotaron movimientos en pesos sobre cuentas en dólares. Se corrigen o se
    // borran tal como están: editarlos no obliga a pasarlos a dólares (ni a tener la tasa del día).
    const oldPesoExpense = {
      ...oldUsdIncome,
      id: 'txn-cop-old',
      type: 'expense',
      amount: 200_000,
      concept: 'Hosting',
      categoryId: 'cat-1',
      // Cuenta ACTIVA a propósito: con una archivada el formulario viejo ya caía a pesos y estas
      // pruebas pasaban sin el arreglo.
      source: { kind: 'account', id: 'acc-usd' },
      destination: null,
      foreignCurrency: null,
      foreignAmount: null,
    } as unknown as Transaction;

    it('un gasto viejo en pesos sobre la cuenta en dólares se edita en pesos', async () => {
      render(<TransactionForm existing={oldPesoExpense} onDone={vi.fn()} />);
      expect(screen.getByText('Monto (COP)')).toBeInTheDocument();
      fireEvent.change(screen.getByPlaceholderText('Nota (opcional)'), {
        target: { value: 'corregido' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      const mockedEdit = vi.mocked(queueTransactionEdit);
      await vi.waitFor(() => expect(mockedEdit).toHaveBeenCalledTimes(1));
      const draft = mockedEdit.mock.calls[0]![2];
      expect(draft.amount).toBe(200_000);
      expect(draft.foreignCurrency).toBeNull();
      expect(draft.foreignAmount).toBeNull();
    });

    it('una transferencia vieja en pesos hacia la cuenta en dólares se edita con un solo monto', async () => {
      const oldPesoTransfer = {
        ...oldPesoExpense,
        id: 'txn-transfer-old',
        type: 'transfer',
        categoryId: null,
        source: { kind: 'account', id: 'acc-1' },
        destination: { kind: 'account', id: 'acc-usd' },
      } as unknown as Transaction;
      render(<TransactionForm existing={oldPesoTransfer} onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      const mockedEdit = vi.mocked(queueTransactionEdit);
      await vi.waitFor(() => expect(mockedEdit).toHaveBeenCalledTimes(1));
      const draft = mockedEdit.mock.calls[0]![2];
      expect(draft.amount).toBe(200_000);
      expect(draft.destinationAmount ?? null).toBeNull();
      expect(draft.foreignCurrency).toBeNull();
    });

    // Cambiar el TIPO sí se revisa: el gasto viejo no puede volverse un abono (que es en pesos)
    // desde la cuenta en dólares; la deuda bajaría sin que baje el saldo en dólares.
    it('un gasto viejo en pesos sobre la cuenta en dólares no se puede pasar a abono', async () => {
      render(<TransactionForm existing={oldPesoExpense} onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Abono' }));
      fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/elige una cuenta en pesos/);
      expect(vi.mocked(queueTransactionEdit)).not.toHaveBeenCalled();
    });

    it('al pasarlo a transferencia, lo que sale de la cuenta en dólares se pide en dólares', () => {
      render(<TransactionForm existing={oldPesoExpense} onDone={vi.fn()} />);
      fireEvent.click(screen.getByRole('button', { name: 'Transferencia' }));
      expect(screen.queryByText('Monto (COP)')).not.toBeInTheDocument();
      expect(screen.getByText('Monto (USD)')).toBeInTheDocument();
    });

    it('editar no deja guardar mientras cargan las cuentas', () => {
      accountsFeed.deliver = false;
      render(<TransactionForm existing={oldUsdIncome} onDone={vi.fn()} />);
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    });

    it('no guarda un abono desde la cuenta en dólares que quedó elegida en el gasto', async () => {
      render(<TransactionForm onDone={vi.fn()} />);
      fireEvent.change(screen.getAllByRole('combobox')[0]!, {
        target: { value: 'account:acc-usd' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Abono' }));
      fillAmount('500000');
      fireEvent.change(screen.getAllByRole('combobox')[1]!, { target: { value: 'card:tc-1' } });
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/elige una cuenta en pesos/);
      expect(mockedCreate).not.toHaveBeenCalled();
    });

    describe('editar un ajuste', () => {
      const adjustment = (source: { kind: string; id: string }) =>
        ({
          id: 'txn-adj',
          type: 'adjustment',
          amount: 50_000,
          concept: 'Reconciliación',
          categoryId: 'cat-ajuste',
          source,
          destination: null,
          adjustmentDirection: 'decrease',
          tags: [],
          note: null,
          fixedMonthlyId: null,
          periodMonth: null,
          date: { toDate: () => new Date(2026, 10, 20, 12) },
        }) as unknown as Transaction;
      const optionValues = () =>
        Array.from((screen.getByRole('combobox') as HTMLSelectElement).options).map((o) => o.value);

      it('el de una cuenta solo se puede mover a otra cuenta', () => {
        render(
          <TransactionForm
            existing={adjustment({ kind: 'account', id: 'acc-1' })}
            onDone={vi.fn()}
          />,
        );
        expect(optionValues()).toContain('account:acc-1');
        expect(optionValues()).not.toContain('card:tc-1');
      });

      it('el de una tarjeta solo se puede mover a otra tarjeta', () => {
        render(
          <TransactionForm existing={adjustment({ kind: 'card', id: 'tc-1' })} onDone={vi.fn()} />,
        );
        expect(optionValues()).toContain('card:tc-1');
        expect(optionValues()).not.toContain('account:acc-1');
      });

      it('uno en pesos no se puede mover a una cuenta en dólares', async () => {
        render(
          <TransactionForm
            existing={adjustment({ kind: 'account', id: 'acc-1' })}
            onDone={vi.fn()}
          />,
        );
        fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-usd' } });
        fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(/elige una cuenta en pesos/);
        expect(queueTransactionEdit).not.toHaveBeenCalled();
      });
    });
  });
});
