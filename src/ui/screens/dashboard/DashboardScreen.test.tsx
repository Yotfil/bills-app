import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Timestamp } from 'firebase/firestore';
import { DashboardScreen } from './DashboardScreen';
import { useSessionStore } from '../../../store/sessionStore';
import { currentMonthKey, formatMonthName } from '../../../lib/date';
import type {
  Account,
  Category,
  FixedObligationMonthly,
  FixedObligationTemplate,
  Transaction,
} from '../../../domain/types';

const now = Timestamp.fromDate(new Date());

const account = {
  id: 'a',
  type: 'savings',
  cachedBalance: 1_000_000,
  archived: false,
} as unknown as Account;
const category = {
  id: 'c1',
  name: 'Comidas',
  color: '#f97316',
  isSystem: false,
  archived: false,
} as unknown as Category;
// Categoría de sistema fuera de los reportes de gasto (D6): sus gastos se ven aparte.
const bankCosts = {
  id: 'c-banco',
  name: 'Costos del banco',
  color: '#78716c',
  isSystem: true,
  includeInSpendReports: false,
  archived: false,
} as unknown as Category;
const txns = [
  { id: 't1', type: 'income', amount: 3_000_000, date: now, categoryId: null, tags: [] },
  { id: 't2', type: 'expense', amount: 200_000, date: now, categoryId: 'c1', tags: [] },
  { id: 't3', type: 'expense', amount: 4_200, date: now, categoryId: 'c-banco', tags: [] },
  // Un cuadre "No sé" del mes (D7).
  {
    id: 't4',
    type: 'adjustment',
    amount: 15_000,
    date: now,
    categoryId: 'c-ajuste',
    adjustmentDirection: 'decrease',
    cuadre: 'unknown',
    tags: [],
  },
] as unknown as Transaction[];

vi.mock('../../../data/accountRepository', () => ({
  subscribeAccounts: (_uid: string, cb: (i: Account[]) => void) => {
    cb([account]);
    return () => {};
  },
}));
vi.mock('../../../data/cardRepository', () => ({
  subscribeCards: (_uid: string, cb: (i: unknown[]) => void) => {
    cb([]);
    return () => {};
  },
}));
vi.mock('../../../data/loanRepository', () => ({
  subscribeLoans: (_uid: string, cb: (i: unknown[]) => void) => {
    cb([]);
    return () => {};
  },
}));
vi.mock('../../../data/categoryRepository', () => ({
  subscribeCategories: (_uid: string, cb: (i: Category[]) => void) => {
    cb([category, bankCosts]);
    return () => {};
  },
}));
vi.mock('../../../data/transactionRepository', () => ({
  subscribeTransactions: (_uid: string, cb: (i: Transaction[]) => void) => {
    cb(txns);
    return () => {};
  },
}));
// Fijos y plantillas que ve cada prueba (por defecto, ninguno). `vi.hoisted` los deja listos antes de
// que corran las factories de vi.mock, que se suben al tope del archivo.
const state = vi.hoisted(() => ({
  fixeds: [] as unknown[],
  templates: [] as unknown[],
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  subscribeFixedMonthly: (_uid: string, month: string, cb: (i: unknown[]) => void) => {
    cb(state.fixeds.filter((f) => (f as { month: string }).month === month));
    return () => {};
  },
}));
vi.mock('../../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: (_uid: string, cb: (i: unknown[]) => void) => {
    cb(state.templates);
    return () => {};
  },
}));
// Evita llamadas de red a la API de tasa durante el render del dashboard.
vi.mock('../../../data/exchangeRate/exchangeRateService', () => ({
  getUsdToCopRate: () => Promise.resolve(null),
  // Tabla del día para el COP en vivo de cuentas en divisa (decisión 2026-07-09): 1 USD = 4.000.
  getUsdRateTable: () =>
    Promise.resolve({
      rates: { USD: 1, COP: 4000 },
      date: '2026-07-09',
      source: 'exchangerate-api',
    }),
}));

/** Un fijo del mes en curso sin pagar que sale de la cuenta 'a'. */
function pendingFixed(partial: Partial<FixedObligationMonthly> = {}): FixedObligationMonthly {
  return {
    id: 'internet',
    month: currentMonthKey(),
    name: 'Internet',
    budgetedAmount: 100_000,
    paymentMethod: { kind: 'account', id: 'a' },
    status: 'pending',
    paidAmount: null,
    ...partial,
  } as FixedObligationMonthly;
}

beforeEach(() => {
  state.fixeds = [];
  state.templates = [];
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
    status: 'authenticated',
  });
});

describe('DashboardScreen', () => {
  it('muestra el número-héroe (disponible real) con el saldo de las cuentas', () => {
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText('Disponible real')).toBeInTheDocument();
    // Sin fijos sin pagar, el disponible es el saldo de la cuenta.
    expect(screen.getByText(/^\$\s1\.000\.000$/)).toBeInTheDocument();
  });

  it('el disponible real descuenta los fijos del mes sin pagar que salen de cuentas (D16)', () => {
    state.fixeds = [pendingFixed()];
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText(/En cuentas/)).toHaveTextContent(
      /En cuentas \$\s1\.000\.000 − fijos del mes sin pagar \$\s100\.000/,
    );
    expect(screen.getByText(/^\$\s900\.000$/)).toBeInTheDocument();
  });

  it('el disponible real es de hoy: no cambia con el selector de mes, el progreso de los fijos sí', () => {
    state.fixeds = [pendingFixed()];
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText(/^\$\s900\.000$/)).toBeInTheDocument();
    expect(screen.getByText('0 de 1 pagados')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));

    expect(screen.getByText(/^\$\s900\.000$/)).toBeInTheDocument();
    expect(screen.queryByText('0 de 1 pagados')).not.toBeInTheDocument();
  });

  it('si el mes en curso aún no tiene sus fijos y hay plantillas activas, lo avisa (D31)', () => {
    state.templates = [
      { id: 'tpl', active: true, archived: false } as unknown as FixedObligationTemplate,
    ];
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(
      screen.getByText(`Aún no se generan los fijos de ${formatMonthName(currentMonthKey())}`),
    ).toBeInTheDocument();
  });

  it('el progreso de los fijos cuenta pendientes y pagados, sin destinados', () => {
    state.fixeds = [
      pendingFixed(),
      pendingFixed({ id: 'luz', status: 'paid', paidAmount: 230_000 }),
    ];
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText('1 de 2 pagados')).toBeInTheDocument();
    expect(screen.getByText('1 pendientes · 1 pagados')).toBeInTheDocument();
    expect(screen.queryByText(/destinados/)).not.toBeInTheDocument();
  });

  it('muestra el desglose por categoría del gasto del mes', () => {
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText('¿En qué se me va?')).toBeInTheDocument();
    expect(screen.getByText('Comidas')).toBeInTheDocument();
  });

  it('los costos del banco no cuentan en Gastos ni en la dona: se ven en su propia línea', () => {
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Costos del banco este mes/)).toHaveTextContent(/4\.200/);
    expect(screen.queryByText('Costos del banco')).not.toBeInTheDocument(); // no es una tajada
    expect(screen.getAllByText(/200\.000/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/204\.200/)).not.toBeInTheDocument();
  });

  it('muestra lo sin explicar al cuadrar del mes', () => {
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: /Sin explicar al cuadrar/ })).toHaveTextContent(
      /15\.000/,
    );
  });

  it('oculta el acceso al onboarding cuando ya hay algo registrado (hay una cuenta)', () => {
    render(
      <MemoryRouter>
        <DashboardScreen />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/Configurar mis datos/)).not.toBeInTheDocument();
  });
});
