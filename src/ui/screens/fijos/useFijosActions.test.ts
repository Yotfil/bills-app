import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useFijosActions } from './useFijosActions';
import { makeFixed } from '../../../domain/__tests__/fixtures';
import { useToastStore } from '../../../store/toastStore';
import type { FixedObligationMonthly } from '../../../domain/types';

// Acciones de la pantalla de Fijos (CLAUDE.md §8.3). D11 (plan Etapa 2): "Eliminar" por selección y
// "Vaciar mes" solo quitan los fijos NO pagados y avisan cuántos pagados se conservan. La regla de
// qué se conserva es del dominio (`splitForCleanup`); aquí se prueba lo que hace la pantalla con ella.
const repo = vi.hoisted(() => ({
  deleteFixedMonthly: vi.fn(async () => {}),
  clearFixedMonthly: vi.fn(async () => 0),
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  addFixedMonthlyFromTemplates: vi.fn(),
  clearFixedMonthly: repo.clearFixedMonthly,
  deleteFixedMonthly: repo.deleteFixedMonthly,
  generateFixedMonthly: vi.fn(),
  markFixedAllocated: vi.fn(),
  markFixedPaidWithoutTransaction: vi.fn(),
  payFixed: vi.fn(),
  revertFixedPayment: vi.fn(),
  updateMonthlyFromTemplate: vi.fn(),
}));
vi.mock('../../../data/budgetRepository', () => ({
  setBudgetManualPaid: vi.fn(),
  setBudgetMonthOverride: vi.fn(),
}));
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));

const MONTH = '2026-12';
const pendiente = makeFixed({ id: 'pendiente', status: 'pending', month: MONTH });
const pagado = makeFixed({ id: 'pagado', status: 'paid', transactionId: 'txn-1', month: MONTH });
const pagado2 = makeFixed({ id: 'pagado-2', status: 'paid', transactionId: null, month: MONTH });

function renderActions(fijos: FixedObligationMonthly[], selected: FixedObligationMonthly[]) {
  const clearSelection = vi.fn();
  const { result } = renderHook(() =>
    useFijosActions({
      uid: 'uid-1',
      month: MONTH,
      fijos,
      unpaid: fijos.filter((f) => f.status !== 'paid'),
      syncDiff: { toAdd: [], toUpdate: [], toRemove: [] },
      hasSyncChanges: false,
      selectedFijos: selected,
      clearSelection,
    }),
  );
  return { result, clearSelection };
}

let confirmSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  useToastStore.setState({ toast: null, error: null });
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  confirmSpy.mockRestore();
});

describe('Eliminar por selección', () => {
  it('quita solo los no pagados y la confirmación avisa que el pagado se conserva', async () => {
    const { result, clearSelection } = renderActions([pendiente, pagado], [pendiente, pagado]);
    await act(() => result.current.handleBulkDelete());

    const message = String(confirmSpy.mock.calls[0]?.[0]);
    expect(message).toContain('¿Eliminar 1 fijo');
    expect(message).toContain('El pagado se conserva con su movimiento');
    expect(repo.deleteFixedMonthly).toHaveBeenCalledTimes(1);
    expect(repo.deleteFixedMonthly).toHaveBeenCalledWith('uid-1', pendiente);
    expect(clearSelection).toHaveBeenCalled();
  });

  it('si todo lo elegido está pagado, no borra nada y avisa cómo quitar un pago', async () => {
    const { result, clearSelection } = renderActions([pagado, pagado2], [pagado, pagado2]);
    await act(() => result.current.handleBulkDelete());

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(repo.deleteFixedMonthly).not.toHaveBeenCalled();
    expect(useToastStore.getState().toast?.text).toContain('deshaz su pago');
    expect(clearSelection).toHaveBeenCalled();
  });
});

describe('Vaciar mes', () => {
  it('la confirmación cuenta los sin pagar y los pagados que se conservan', async () => {
    const { result } = renderActions([pendiente, pagado, pagado2], []);
    await act(() => result.current.handleClearMonth());

    const message = String(confirmSpy.mock.calls[0]?.[0]);
    expect(message).toContain('1 fijo sin pagar');
    expect(message).toContain('Los 2 pagados se conservan con su movimiento');
    expect(repo.clearFixedMonthly).toHaveBeenCalledWith('uid-1', MONTH);
  });

  it('si todo el mes está pagado, no vacía nada y lo avisa', async () => {
    const { result } = renderActions([pagado, pagado2], []);
    await act(() => result.current.handleClearMonth());

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(repo.clearFixedMonthly).not.toHaveBeenCalled();
    expect(useToastStore.getState().toast?.text).toContain('pagados');
  });

  it('si el dueño cancela, no vacía nada', async () => {
    confirmSpy.mockReturnValue(false);
    const { result } = renderActions([pendiente, pagado], []);
    await act(() => result.current.handleClearMonth());
    expect(repo.clearFixedMonthly).not.toHaveBeenCalled();
  });
});
