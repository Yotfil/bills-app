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
});
