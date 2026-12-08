import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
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
    // Los dos toques en el mismo turno, antes del re-render que deshabilita el botón.
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(data.payLinkedCuota).toHaveBeenCalledTimes(1);
    expect(data.payLinkedCuota).toHaveBeenCalledWith(
      'u1',
      { kind: 'card', id: 'tc-davivienda' },
      MONTH,
    );
  });

  // D12: una cuota marcada "Este mes no aplica" no se muestra pendiente, y pagarla pide confirmación.
  it('una cuota que no aplica este mes lo dice y pide confirmación antes de pagarla', () => {
    monthly = [{ ...cuota('pending'), notApplicable: true }];
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderScreen();
    expect(screen.getByText('No aplica')).toBeInTheDocument();
    expect(screen.queryByText('Pendiente')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pagar cuota' }));

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/no aplica/));
    expect(data.payLinkedCuota).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('dos toques en "Deshacer" deshacen una sola vez', () => {
    monthly = [cuota('paid')];
    data.revertFixedPayment.mockReturnValue(new Promise(() => {}));
    renderScreen();
    const button = screen.getByRole('button', { name: 'Deshacer pago de la cuota' });
    // Los dos toques en el mismo turno, antes del re-render que deshabilita el botón.
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(data.revertFixedPayment).toHaveBeenCalledTimes(1);
  });

  // Etapa 2, PR 5: una cuota enlazada con "Ya lo anoté" conserva el abono del dueño al deshacer (la
  // deuda no vuelve a subir). Se confirma, para no volver a pagarla creyendo que la plata volvió.
  it('deshacer una cuota enlazada pide confirmación y, si se cancela, no hace nada', () => {
    monthly = [{ ...cuota('paid'), paidByLink: true }];
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderScreen();

    fireEvent.click(screen.getByRole('button', { name: 'Deshacer pago de la cuota' }));

    expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/se conserva/));
    expect(data.revertFixedPayment).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('si deshacer falla, el error se muestra en esa tarjeta', async () => {
    monthly = [cuota('paid')];
    data.revertFixedPayment.mockRejectedValue(new Error('sin red'));
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer pago de la cuota' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('sin red');
    expect(alert.closest('li')).toHaveTextContent('Davivienda');
  });

  // Sin conexión un pago queda en curso hasta que vuelve la red: no debe bloquear a las demás.
  it('mientras una cuota se paga, la de otra tarjeta sigue disponible', () => {
    const nu = makeCard({ id: 'tc-nu', name: 'Nu', sortOrder: 1 });
    const tplNu = makeTemplate({
      id: 'tpl-nu',
      payKind: 'debt_payment',
      debtTargetId: 'tc-nu',
      budgetedAmount: 500_000,
    });
    collections.subscribeCards = { items: [card, nu], loading: false };
    collections.subscribeFixedTemplates = { items: [template, tplNu], loading: false };
    monthly = [cuota('pending')];
    data.payLinkedCuota.mockReturnValue(new Promise(() => {}));
    renderScreen();
    const [davivienda, tarjetaNu] = screen.getAllByRole('button', { name: 'Pagar cuota' });
    fireEvent.click(davivienda!);
    expect(davivienda).toBeDisabled();
    expect(tarjetaNu).toBeEnabled();
    fireEvent.click(tarjetaNu!);
    expect(data.payLinkedCuota).toHaveBeenCalledTimes(2);
    expect(data.payLinkedCuota).toHaveBeenLastCalledWith(
      'u1',
      { kind: 'card', id: 'tc-nu' },
      MONTH,
    );
  });
});
