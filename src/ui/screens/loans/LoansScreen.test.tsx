import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LoansScreen } from './LoansScreen';
import { useSessionStore } from '../../../store/sessionStore';
import { makeFixed, makeLoan, makeTemplate } from '../../../domain/__tests__/fixtures';
import { currentMonthKey } from '../../../lib/date';
import type { FixedObligationMonthly } from '../../../domain/types';

// Créditos (CLAUDE.md §5.6). Causa 5 del plan de la Etapa 2: "Pagar cuota" y "Deshacer" no tenían
// protección; dos toques pagaban (o deshacían) dos veces, y un error se perdía en silencio.
type Collection = { items: unknown[]; loading: boolean };
let collections: Record<string, Collection> = {};
let monthly: FixedObligationMonthly[] = [];

const data = vi.hoisted(() => ({
  payLinkedCuota: vi.fn(),
  revertFixedPayment: vi.fn(),
}));

vi.mock('../../../data/loanRepository', () => ({
  subscribeLoans: function subscribeLoans() {},
  archiveLoan: vi.fn(),
  deleteLoan: vi.fn(),
}));
vi.mock('../../../data/accountRepository', () => ({
  subscribeAccounts: function subscribeAccounts() {},
}));
vi.mock('../../../data/transactionRepository', () => ({
  subscribeTransactions: function subscribeTransactions() {},
}));
vi.mock('../../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: function subscribeFixedTemplates() {},
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  revertFixedPayment: data.revertFixedPayment,
  syncMonthlyAmount: vi.fn(),
}));
vi.mock('../../../data/cuotaService', () => ({ payLinkedCuota: data.payLinkedCuota }));
vi.mock('../../../data/reconciliationService', () => ({ reconcileLoan: vi.fn() }));
vi.mock('../../hooks/useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
vi.mock('../../hooks/useFixedMonthly', () => ({
  useFixedMonthly: () => ({ items: monthly, loading: false }),
}));

const MONTH = currentMonthKey();
const loan = makeLoan({ id: 'loan-carro', name: 'Carro', monthlyPayment: 2_700_000 });
// La cuota ligada: un fijo "abono a deuda" que apunta al crédito (§5.6).
const template = makeTemplate({
  id: 'tpl-cuota',
  name: 'Cuota Carro',
  payKind: 'debt_payment',
  debtTargetId: 'loan-carro',
  budgetedAmount: 2_700_000,
});
const cuota = (status: FixedObligationMonthly['status']) =>
  makeFixed({
    id: 'fx-cuota',
    templateId: 'tpl-cuota',
    month: MONTH,
    name: 'Cuota Carro',
    payKind: 'debt_payment',
    debtTargetId: 'loan-carro',
    budgetedAmount: 2_700_000,
    status,
    transactionId: status === 'paid' ? 'txn-1' : null,
  });

const renderScreen = () =>
  render(
    <MemoryRouter>
      <LoansScreen />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
  } as Partial<ReturnType<typeof useSessionStore.getState>>);
  collections = {
    subscribeLoans: { items: [loan], loading: false },
    subscribeFixedTemplates: { items: [template], loading: false },
  };
});

describe('LoansScreen — cuota ligada', () => {
  it('dos toques en "Pagar cuota" pagan una sola vez', () => {
    monthly = [cuota('pending')];
    data.payLinkedCuota.mockReturnValue(new Promise(() => {})); // el pago sigue en curso
    renderScreen();
    const button = screen.getByRole('button', { name: 'Pagar cuota' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(data.payLinkedCuota).toHaveBeenCalledTimes(1);
    expect(data.payLinkedCuota).toHaveBeenCalledWith(
      'u1',
      { kind: 'loan', id: 'loan-carro' },
      MONTH,
    );
  });

  it('dos toques en "Deshacer" deshacen una sola vez', () => {
    monthly = [cuota('paid')];
    data.revertFixedPayment.mockReturnValue(new Promise(() => {}));
    renderScreen();
    const button = screen.getByRole('button', { name: 'Deshacer pago de la cuota' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(data.revertFixedPayment).toHaveBeenCalledTimes(1);
  });

  it('si el pago falla, el error se muestra', async () => {
    monthly = [cuota('pending')];
    data.payLinkedCuota.mockRejectedValue(new Error('sin red'));
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Pagar cuota' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
  });
});
