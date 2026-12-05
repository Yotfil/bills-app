import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CardsScreen } from './CardsScreen';
import { useSessionStore } from '../../store/sessionStore';
import { makeCard, makeFixed, makeTemplate } from '../../domain/__tests__/fixtures';
import { currentMonthKey } from '../../lib/date';
import type { FixedObligationMonthly } from '../../domain/types';

// Tarjetas (CLAUDE.md §5.5). Causa 5 del plan de la Etapa 2: "Pagar cuota" y "Deshacer" no tenían
// protección; dos toques pagaban (o deshacían) dos veces, y un error se perdía en silencio.
type Collection = { items: unknown[]; loading: boolean };
let collections: Record<string, Collection> = {};
let monthly: FixedObligationMonthly[] = [];

const data = vi.hoisted(() => ({
  payLinkedCuota: vi.fn(),
  revertFixedPayment: vi.fn(),
}));

vi.mock('../../data/cardRepository', () => ({
  subscribeCards: function subscribeCards() {},
  archiveCard: vi.fn(),
  deleteCard: vi.fn(),
}));
vi.mock('../../data/transactionRepository', () => ({
  subscribeTransactions: function subscribeTransactions() {},
}));
vi.mock('../../data/fixedTemplateRepository', () => ({
  subscribeFixedTemplates: function subscribeFixedTemplates() {},
}));
vi.mock('../../data/fixedMonthlyRepository', () => ({
  revertFixedPayment: data.revertFixedPayment,
}));
vi.mock('../../data/cuotaService', () => ({ payLinkedCuota: data.payLinkedCuota }));
vi.mock('../hooks/useUserCollection', () => ({
  useUserCollection: (subscribe: { name: string }) =>
    collections[subscribe.name] ?? { items: [], loading: false },
}));
vi.mock('../hooks/useFixedMonthly', () => ({
  useFixedMonthly: () => ({ items: monthly, loading: false }),
}));
vi.mock('../hooks/useUsdRateTable', () => ({
  useUsdRateTable: () => ({ table: null, loading: false }),
}));

const MONTH = currentMonthKey();
const card = makeCard({ id: 'tc-davivienda', name: 'Davivienda', cachedDebt: 800_000 });
// La cuota ligada: un fijo "abono a deuda" que apunta a la tarjeta (§5.5).
const template = makeTemplate({
  id: 'tpl-tc',
  name: 'Pago fijo TC',
  payKind: 'debt_payment',
  debtTargetId: 'tc-davivienda',
  budgetedAmount: 350_000,
});
const cuota = (status: FixedObligationMonthly['status']) =>
  makeFixed({
    id: 'fx-tc',
    templateId: 'tpl-tc',
    month: MONTH,
    name: 'Pago fijo TC',
    payKind: 'debt_payment',
    debtTargetId: 'tc-davivienda',
    budgetedAmount: 350_000,
    status,
    transactionId: status === 'paid' ? 'txn-1' : null,
  });

const renderScreen = () =>
  render(
    <MemoryRouter>
      <CardsScreen />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
  } as Partial<ReturnType<typeof useSessionStore.getState>>);
  collections = {
    subscribeCards: { items: [card], loading: false },
    subscribeFixedTemplates: { items: [template], loading: false },
  };
});

describe('CardsScreen — cuota ligada', () => {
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
      { kind: 'card', id: 'tc-davivienda' },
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

  it('si deshacer falla, el error se muestra', async () => {
    monthly = [cuota('paid')];
    data.revertFixedPayment.mockRejectedValue(new Error('sin red'));
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer pago de la cuota' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
  });
});
