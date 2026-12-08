import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PayFixedModal } from './PayFixedModal';
import {
  accountRef,
  makeAccount,
  makeCard,
  makeFixed,
  makeLoan,
} from '../../../domain/__tests__/fixtures';
import type { FixedObligationMonthly } from '../../../domain/types';

// Pagar un fijo (CLAUDE.md §5.3). Etapa 2, PR 9 (D1): si es la cuota de un crédito, se prellenan sus
// intereses y seguro (saldo × tasa / 12 + seguro), editables; el crédito baja solo el capital.
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));

const account = makeAccount({ id: 'acc-1', name: 'Bancolombia' });
const avVillas = makeLoan({
  id: 'loan-av',
  name: 'AV Villas',
  cachedBalance: 10_000_000,
  annualRate: 0.24,
  monthlyInsurance: 30_000,
});
const davivienda = makeCard({ id: 'tc-dav', name: 'Davivienda' });
const cuota = (debtTargetId: string): FixedObligationMonthly =>
  makeFixed({
    id: 'fx-cuota',
    name: 'Préstamos AV Villas',
    payKind: 'debt_payment',
    debtTargetId,
    budgetedAmount: 1_400_000,
    paymentMethod: accountRef('acc-1'),
  });

function renderModal(fixed: FixedObligationMonthly) {
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  render(
    <PayFixedModal
      open
      fixed={fixed}
      accounts={[account]}
      cards={[davivienda]}
      loans={[avVillas]}
      onClose={vi.fn()}
      onConfirm={onConfirm}
    />,
  );
  return { onConfirm, submit: () => fireEvent.click(screen.getByText('Confirmar pago')) };
}
const costInput = () => screen.getByLabelText(/Intereses y seguro/);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('PayFixedModal — cuota de un crédito (D1)', () => {
  it('prellena intereses y seguro y los manda con el pago', async () => {
    const { onConfirm, submit } = renderModal(cuota('loan-av'));
    expect(costInput()).toHaveValue('230.000');
    submit();
    await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith({
      amount: 1_400_000,
      paymentMethod: accountRef('acc-1'),
      debtTarget: { kind: 'loan', id: 'loan-av' },
      financeCost: 230_000,
    });
  });

  it('lo corregido a mano es lo que se paga', async () => {
    const { onConfirm, submit } = renderModal(cuota('loan-av'));
    fireEvent.change(costInput(), { target: { value: '' } });
    submit();
    await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm.mock.calls[0]![0]).toMatchObject({ financeCost: null });
  });

  it('el prellenado sigue al monto: si el pago baja, los intereses no pasan de él', () => {
    renderModal(cuota('loan-av'));
    const amountInput = screen.getByDisplayValue('1.400.000');
    fireEvent.change(amountInput, { target: { value: '100000' } });
    expect(costInput()).toHaveValue('100.000'); // tope: el pago
    fireEvent.change(amountInput, { target: { value: '2000000' } });
    expect(costInput()).toHaveValue('230.000'); // vuelve al cálculo completo
  });

  it('después de tocar los intereses, cambiar el monto ya no los pisa', () => {
    renderModal(cuota('loan-av'));
    const amountInput = screen.getByDisplayValue('1.400.000');
    fireEvent.change(costInput(), { target: { value: '215000' } });
    fireEvent.change(amountInput, { target: { value: '2000000' } });
    expect(costInput()).toHaveValue('215.000');
  });

  it('no deja pagar con intereses mayores que el monto', async () => {
    const { onConfirm, submit } = renderModal(cuota('loan-av'));
    fireEvent.change(costInput(), { target: { value: '2000000' } });
    submit();
    expect(await screen.findByRole('alert')).toHaveTextContent(/no pueden superar el abono/);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('el abono a una tarjeta y un gasto no muestran intereses', async () => {
    const { onConfirm, submit } = renderModal(cuota('tc-dav'));
    expect(screen.queryByLabelText(/Intereses y seguro/)).toBeNull();
    submit();
    await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm.mock.calls[0]![0]).toMatchObject({ financeCost: null });
  });
});
