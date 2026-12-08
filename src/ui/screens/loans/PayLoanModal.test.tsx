import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PayLoanModal } from './PayLoanModal';
import { useSessionStore } from '../../../store/sessionStore';
import { makeAccount, makeLoan } from '../../../domain/__tests__/fixtures';

// Abonar a un crédito sin cuota ligada (CLAUDE.md §5.6). Causa 11 del plan de la Etapa 2: el botón
// se protegía con estado, así que dos toques seguidos creaban dos abonos; y un error se perdía.
const data = vi.hoisted(() => ({ createTransaction: vi.fn() }));
vi.mock('../../../data/transactionService', () => ({
  createTransaction: data.createTransaction,
}));

const loan = makeLoan({ id: 'loan-1', name: 'AV Villas', monthlyPayment: 1_400_000 });
const account = makeAccount({ id: 'acc-1', name: 'Bancolombia' });

function renderModal() {
  const onClose = vi.fn();
  render(<PayLoanModal open loan={loan} accounts={[account]} onClose={onClose} />);
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: 'account:acc-1' },
  });
  return { onClose, submit: screen.getByRole('button', { name: 'Confirmar abono' }) };
}

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
  } as Partial<ReturnType<typeof useSessionStore.getState>>);
});

describe('PayLoanModal', () => {
  it('dos toques en "Confirmar abono" crean un solo abono', () => {
    data.createTransaction.mockReturnValue(new Promise(() => {})); // sigue guardando
    const { submit } = renderModal();
    // Los dos toques en el mismo turno, antes del re-render que deshabilita el botón.
    act(() => {
      fireEvent.click(submit);
      fireEvent.click(submit);
    });
    expect(data.createTransaction).toHaveBeenCalledTimes(1);
  });

  it('si el abono falla, muestra el error y no se cierra', async () => {
    data.createTransaction.mockRejectedValue(new Error('sin red'));
    const { submit, onClose } = renderModal();
    fireEvent.click(submit);
    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('si el abono se guarda, se cierra', async () => {
    data.createTransaction.mockResolvedValue('txn-1');
    const { submit, onClose } = renderModal();
    fireEvent.click(submit);
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  // Causa 9 del plan de la Etapa 2: el crédito es en pesos; abonarle desde una cuenta en dólares
  // creaba un abono en pesos sobre esa cuenta y su saldo visible (en dólares) no bajaba.
  it('solo ofrece cuentas en pesos y avisa por qué faltan las otras', () => {
    const usd = makeAccount({
      id: 'usd-1',
      name: 'Global66',
      foreignCurrency: 'USD',
      foreignAmount: 100,
    });
    render(<PayLoanModal open loan={loan} accounts={[account, usd]} onClose={vi.fn()} />);
    const options = screen.getAllByRole('option').map((o) => o.textContent);
    expect(options).toContain('Bancolombia');
    expect(options).not.toContain('Global66');
    expect(screen.getByText(/otra moneda no aparecen/)).toBeInTheDocument();
  });

  // Etapa 2, PR 9 (D1): el abono separa intereses y seguro. Se prellenan (saldo × tasa / 12 + seguro) y
  // son editables; la cuenta baja el abono completo y el crédito solo el capital.
  describe('intereses y seguro', () => {
    const withRate = makeLoan({
      id: 'loan-1',
      name: 'AV Villas',
      monthlyPayment: 1_400_000,
      cachedBalance: 10_000_000,
      annualRate: 0.24,
      monthlyInsurance: 30_000,
    });
    const renderWithRate = (target = withRate) => {
      render(<PayLoanModal open loan={target} accounts={[account]} onClose={vi.fn()} />);
      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'account:acc-1' } });
    };
    const costInput = () => screen.getByLabelText(/Intereses y seguro/);
    const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Confirmar abono' }));

    it('prellena intereses (saldo × tasa / 12) más el seguro y los guarda en el abono', async () => {
      data.createTransaction.mockResolvedValue('txn-1');
      renderWithRate();
      expect(costInput()).toHaveValue('230.000');
      expect(screen.getByText(/Baja el crédito/).textContent).toContain('1.170.000');
      submit();
      await vi.waitFor(() => expect(data.createTransaction).toHaveBeenCalledTimes(1));
      expect(data.createTransaction).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({
          type: 'debt_payment',
          amount: 1_400_000,
          destination: { kind: 'loan', id: 'loan-1' },
          financeCost: 230_000,
        }),
      );
    });

    it('lo corregido a mano es lo que se guarda', async () => {
      data.createTransaction.mockResolvedValue('txn-1');
      renderWithRate();
      fireEvent.change(costInput(), { target: { value: '215000' } });
      submit();
      await vi.waitFor(() => expect(data.createTransaction).toHaveBeenCalledTimes(1));
      expect(data.createTransaction.mock.calls[0]![1]).toMatchObject({ financeCost: 215_000 });
    });

    it('el prellenado sigue al monto: si el abono baja, los intereses no pasan de él', () => {
      renderWithRate();
      const amountInput = screen.getByDisplayValue('1.400.000');
      fireEvent.change(amountInput, { target: { value: '100000' } });
      expect(costInput()).toHaveValue('100.000'); // tope: el abono
      fireEvent.change(amountInput, { target: { value: '2000000' } });
      expect(costInput()).toHaveValue('230.000'); // vuelve al cálculo completo
    });

    it('después de tocar los intereses, cambiar el monto ya no los pisa', () => {
      renderWithRate();
      const amountInput = screen.getByDisplayValue('1.400.000');
      fireEvent.change(costInput(), { target: { value: '215000' } });
      fireEvent.change(amountInput, { target: { value: '2000000' } });
      expect(costInput()).toHaveValue('215.000');
    });

    it('un crédito sin tasa ni seguro abona todo a capital, como antes', async () => {
      data.createTransaction.mockResolvedValue('txn-1');
      renderWithRate(loan);
      expect(costInput()).toHaveValue('');
      submit();
      await vi.waitFor(() => expect(data.createTransaction).toHaveBeenCalledTimes(1));
      expect(data.createTransaction.mock.calls[0]![1]).not.toHaveProperty('financeCost');
    });

    it('no deja guardar intereses mayores que el abono', async () => {
      renderWithRate();
      fireEvent.change(costInput(), { target: { value: '1500000' } });
      submit();
      expect(await screen.findByRole('alert')).toHaveTextContent(/no pueden superar el abono/);
      expect(data.createTransaction).not.toHaveBeenCalled();
    });
  });
});
