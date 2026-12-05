import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useQueuedTransactionSave } from './useQueuedTransactionSave';
import { useToastStore } from '../../store/toastStore';
import { queueTransaction, queueTransactionDelete } from '../../data/transactionService';
import { track } from '../../data/usageTracker';
import { makeTxn } from '../../domain/__tests__/fixtures';

// Registro de uso (CLAUDE.md §5.12): los "Deshacer" y errores de sincronización de Anotar llevan su
// `surface`; los del formulario completo siguen con la forma de la línea base.
vi.mock('../../data/transactionService', () => ({
  queueTransaction: vi.fn(() => ({ id: 'txn-1', synced: Promise.resolve() })),
  queueTransactionEdit: vi.fn(),
  queueTransactionDelete: vi.fn(async () => ({ synced: Promise.resolve(), touchesBudgets: false })),
}));
vi.mock('../../data/usageTracker', () => ({ track: vi.fn() }));

beforeEach(() => {
  vi.mocked(track).mockClear();
  vi.mocked(queueTransaction).mockClear();
  vi.mocked(queueTransactionDelete).mockClear();
  useToastStore.setState({ toast: null, error: null });
});

async function saveAndUndo(surface?: 'anotar') {
  const { result } = renderHook(() => useQueuedTransactionSave());
  await act(() => result.current.saveNew('u1', makeTxn(), 'Café $9.500', surface));
  act(() => useToastStore.getState().toast!.undo!());
  await vi.waitFor(() => expect(queueTransactionDelete).toHaveBeenCalled());
}

describe('useQueuedTransactionSave', () => {
  it('desde Anotar, "Deshacer" lleva la superficie', async () => {
    await saveAndUndo('anotar');
    expect(track).toHaveBeenCalledWith('capture_undo', { type: 'expense', surface: 'anotar' });
  });

  it('sin superficie, el evento queda igual que en la línea base', async () => {
    await saveAndUndo();
    expect(track).toHaveBeenCalledWith('capture_undo', { type: 'expense' });
  });

  it('un rechazo del servidor desde Anotar se registra con su superficie', async () => {
    vi.mocked(queueTransaction).mockReturnValueOnce({
      id: 'txn-2',
      synced: Promise.reject(new Error('permiso')),
    });
    const { result } = renderHook(() => useQueuedTransactionSave());
    await act(() => result.current.saveNew('u1', makeTxn(), 'Café', 'anotar'));
    await vi.waitFor(() =>
      expect(track).toHaveBeenCalledWith('capture_error', {
        mode: 'new',
        surface: 'anotar',
        code: 'sync_failed',
      }),
    );
  });

  it('eliminar no espera al servidor: avisa al instante y, si el servidor lo rechaza, lo registra', async () => {
    vi.mocked(queueTransactionDelete).mockResolvedValueOnce({
      synced: Promise.reject(new Error('permiso')),
      touchesBudgets: false,
    });
    const { result } = renderHook(() => useQueuedTransactionSave());
    await act(() => result.current.saveDelete('u1', 'txn-9'));
    expect(queueTransactionDelete).toHaveBeenCalledWith('u1', 'txn-9');
    expect(useToastStore.getState().toast?.text).toBe('Movimiento eliminado');
    await vi.waitFor(() =>
      expect(track).toHaveBeenCalledWith('capture_error', { mode: 'delete', code: 'sync_failed' }),
    );
    expect(useToastStore.getState().error?.text).toContain('No se pudo eliminar en el servidor');
  });

  it('eliminar un ingreso que subió presupuestos sí espera al servidor antes de avisar', async () => {
    let confirm!: () => void;
    const synced = new Promise<void>((resolve) => (confirm = resolve));
    vi.mocked(queueTransactionDelete).mockResolvedValueOnce({ synced, touchesBudgets: true });
    const { result } = renderHook(() => useQueuedTransactionSave());
    let done = false;
    const deleting = result.current.saveDelete('u1', 'txn-9').then(() => (done = true));
    await vi.waitFor(() => expect(queueTransactionDelete).toHaveBeenCalled());
    await Promise.resolve();
    expect(done).toBe(false);
    expect(useToastStore.getState().toast).toBeNull();
    confirm();
    await act(() => deleting);
    expect(useToastStore.getState().toast?.text).toBe('Movimiento eliminado');
  });
});
