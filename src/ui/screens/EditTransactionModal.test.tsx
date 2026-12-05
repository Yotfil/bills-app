import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { EditTransactionModal } from './EditTransactionModal';
import { useSessionStore } from '../../store/sessionStore';
import { useToastStore } from '../../store/toastStore';
import { queueTransactionDelete } from '../../data/transactionService';
import { track } from '../../data/usageTracker';
import { makeTransaction } from '../testing/makeTransaction';

// El formulario de edición tiene sus propios tests: aquí basta un sustituto que "guarda".
vi.mock('./TransactionForm', () => ({
  TransactionForm: ({ onDone }: { onDone: () => void }) => (
    <button type="button" onClick={onDone}>
      Guardar cambios
    </button>
  ),
}));
vi.mock('../../data/transactionService', () => ({
  queueTransaction: vi.fn(),
  queueTransactionEdit: vi.fn(),
  queueTransactionDelete: vi.fn(async () => ({ synced: Promise.resolve(), touchesBudgets: false })),
}));
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));

const txn = makeTransaction({ id: 't1', concept: 'Café' });

beforeEach(() => {
  vi.clearAllMocks();
  useSessionStore.setState({ user: { uid: 'u1', email: null, displayName: null } });
  useToastStore.setState({ toast: null, error: null });
});

describe('EditTransactionModal', () => {
  it('cerrado si no hay movimiento', () => {
    render(<EditTransactionModal transaction={null} onClose={vi.fn()} />);
    expect(screen.queryByText('Editar movimiento')).not.toBeInTheDocument();
  });

  it('guardar la edición cierra el modal', () => {
    const onClose = vi.fn();
    render(<EditTransactionModal transaction={txn} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('eliminar pide confirmación, borra sin esperar al servidor, lo registra y cierra', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onClose = vi.fn();
    render(<EditTransactionModal transaction={txn} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar movimiento' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(queueTransactionDelete).toHaveBeenCalledWith('u1', 't1');
    expect(track).toHaveBeenCalledWith('txn_delete', { type: 'expense' });
    expect(useToastStore.getState().toast?.text).toBe('Movimiento eliminado');
  });

  it('si no se pudo eliminar, lo dice y el modal sigue abierto', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.mocked(queueTransactionDelete).mockRejectedValueOnce(new Error('sin permiso'));
    const onClose = vi.fn();
    render(<EditTransactionModal transaction={txn} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar movimiento' }));
    await waitFor(() => expect(useToastStore.getState().error).not.toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalledWith('txn_delete', expect.anything());
  });

  it('un segundo toque mientras se elimina no borra dos veces', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let applied!: () => void;
    vi.mocked(queueTransactionDelete).mockReturnValueOnce(
      new Promise((resolve) => {
        applied = () => resolve({ synced: Promise.resolve(), touchesBudgets: false });
      }),
    );
    const onClose = vi.fn();
    render(<EditTransactionModal transaction={txn} onClose={onClose} />);
    const button = screen.getByRole('button', { name: 'Eliminar movimiento' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole('button', { name: 'Eliminando…' })).toBeDisabled();
    applied();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(queueTransactionDelete).toHaveBeenCalledTimes(1);
  });

  it('si no confirma, no borra nada', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const onClose = vi.fn();
    render(<EditTransactionModal transaction={txn} onClose={onClose} />);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar movimiento' }));
    expect(queueTransactionDelete).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
