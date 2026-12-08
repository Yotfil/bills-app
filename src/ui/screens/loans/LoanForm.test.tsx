import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { LoanForm } from './LoanForm';
import { useSessionStore } from '../../../store/sessionStore';
import { makeLoan } from '../../../domain/__tests__/fixtures';

// Crear/editar un crédito (CLAUDE.md §5.6). Etapa 2, PR 9 (D1): el crédito guarda el seguro mensual que
// el banco cobra dentro de la cuota; con los intereses, es la parte que no baja el saldo.
const data = vi.hoisted(() => ({
  createLoan: vi.fn(),
  updateLoan: vi.fn(),
  syncCuotaFromLoan: vi.fn(),
}));
vi.mock('../../../data/loanRepository', () => ({
  createLoan: data.createLoan,
  updateLoan: data.updateLoan,
}));
vi.mock('../../../data/cuotaService', () => ({ syncCuotaFromLoan: data.syncCuotaFromLoan }));

beforeEach(() => {
  vi.clearAllMocks();
  data.createLoan.mockResolvedValue('loan-new');
  data.updateLoan.mockResolvedValue(undefined);
  useSessionStore.setState({
    user: { uid: 'u1', email: 'a@b.co', displayName: null },
  } as Partial<ReturnType<typeof useSessionStore.getState>>);
});

const insuranceInput = () => screen.getByPlaceholderText(/Seguro mensual/);

describe('LoanForm — seguro mensual (D1)', () => {
  it('al crear, guarda el seguro mensual', async () => {
    const onClose = vi.fn();
    render(<LoanForm open onClose={onClose} />);
    fireEvent.change(screen.getByPlaceholderText(/Nombre/), { target: { value: 'AV Villas' } });
    fireEvent.change(screen.getByPlaceholderText(/Cuota mensual/), {
      target: { value: '1400000' },
    });
    fireEvent.change(insuranceInput(), { target: { value: '30000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear crédito' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(data.createLoan).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ monthlyPayment: 1_400_000, monthlyInsurance: 30_000 }),
    );
  });

  it('al editar, muestra el seguro guardado y guarda el nuevo (vacío = 0)', async () => {
    const loan = makeLoan({ id: 'loan-1', name: 'AV Villas', monthlyInsurance: 30_000 });
    const onClose = vi.fn();
    render(<LoanForm open loan={loan} onClose={onClose} />);
    expect(insuranceInput()).toHaveValue('30.000');
    fireEvent.change(insuranceInput(), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(data.updateLoan).toHaveBeenCalledWith(
      'u1',
      'loan-1',
      expect.objectContaining({ monthlyInsurance: 0 }),
    );
  });

  it('explica para qué sirven la tasa y el seguro', () => {
    render(<LoanForm open onClose={vi.fn()} />);
    expect(screen.getByText(/no bajan el saldo/i)).toBeInTheDocument();
  });
});
