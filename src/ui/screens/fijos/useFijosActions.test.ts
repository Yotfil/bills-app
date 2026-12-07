import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { FirebaseError } from 'firebase/app';
import { useFijosActions } from './useFijosActions';
import { makeFixed, makeTemplate } from '../../../domain/__tests__/fixtures';
import { useToastStore } from '../../../store/toastStore';
import { useFixedSyncStore } from '../../../store/fixedSyncStore';
import type { FixedObligationMonthly } from '../../../domain/types';

// Acciones de la pantalla de Fijos (CLAUDE.md §8.3). D11 (plan Etapa 2): "Eliminar" por selección y
// "Vaciar mes" solo quitan los fijos NO pagados y avisan cuántos pagados se conservan. La regla de
// qué se conserva es del dominio (`splitForCleanup`); aquí se prueba lo que hace la pantalla con ella.
const repo = vi.hoisted(() => ({
  deleteFixedMonthly: vi.fn(async () => {}),
  clearFixedMonthly: vi.fn(async () => 0),
  generateFixedMonthly: vi.fn(),
  addFixedMonthlyFromTemplates: vi.fn(),
  updateMonthlyFromTemplate: vi.fn(),
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  addFixedMonthlyFromTemplates: repo.addFixedMonthlyFromTemplates,
  clearFixedMonthly: repo.clearFixedMonthly,
  deleteFixedMonthly: repo.deleteFixedMonthly,
  generateFixedMonthly: repo.generateFixedMonthly,
  markFixedAllocated: vi.fn(),
  payFixed: vi.fn(),
  revertFixedPayment: vi.fn(),
  updateMonthlyFromTemplate: repo.updateMonthlyFromTemplate,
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

function renderActions(
  fijos: FixedObligationMonthly[],
  selected: FixedObligationMonthly[],
  state: {
    loading?: boolean;
    syncReady?: boolean;
    syncDiff?: Parameters<typeof useFijosActions>[0]['syncDiff'];
  } = {},
) {
  const clearSelection = vi.fn();
  const { result } = renderHook(() =>
    useFijosActions({
      uid: 'uid-1',
      month: MONTH,
      loading: state.loading ?? false,
      syncReady: state.syncReady ?? true,
      fijos,
      syncDiff: state.syncDiff ?? { toAdd: [], toUpdate: [], toRemove: [] },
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
  useFixedSyncStore.setState({ dismissedMonths: {} });
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
});

afterEach(() => {
  confirmSpy.mockRestore();
});

describe('Eliminar por selección', () => {
  it('con varios sin pagar, la confirmación habla en plural', async () => {
    const otro = makeFixed({ id: 'otro', status: 'allocated', month: MONTH });
    const { result } = renderActions([pendiente, otro], [pendiente, otro]);
    await act(() => result.current.handleBulkDelete());
    expect(String(confirmSpy.mock.calls[0]?.[0])).toContain('¿Eliminar 2 fijos de este mes?');
    expect(repo.deleteFixedMonthly).toHaveBeenCalledTimes(2);
  });

  it('quita solo los no pagados y la confirmación avisa que el pagado se conserva', async () => {
    const { result, clearSelection } = renderActions([pendiente, pagado], [pendiente, pagado]);
    await act(() => result.current.handleBulkDelete());

    const message = String(confirmSpy.mock.calls[0]?.[0]);
    expect(message).toContain('¿Eliminar 1 fijo de este mes?');
    expect(message).toContain('El pagado se conserva.');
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
    expect(message).toContain('Se elimina 1 fijo sin pagar');
    // Uno de los pagados no tiene movimiento ("ya estaba pagado"): el texto no promete uno.
    expect(message).toContain('Los 2 pagados se conservan.');
    expect(repo.clearFixedMonthly).toHaveBeenCalledWith('uid-1', MONTH);
  });

  it('si todo el mes está pagado, no vacía nada y lo avisa', async () => {
    const { result } = renderActions([pagado, pagado2], []);
    await act(() => result.current.handleClearMonth());

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(repo.clearFixedMonthly).not.toHaveBeenCalled();
    expect(useToastStore.getState().toast?.text).toContain('pagados');
  });

  it('mientras carga el mes no hace nada (los fijos en pantalla pueden ser del mes anterior)', async () => {
    const { result } = renderActions([pendiente, pagado], [], { loading: true });
    await act(() => result.current.handleClearMonth());

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(repo.clearFixedMonthly).not.toHaveBeenCalled();
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('si el dueño cancela, no vacía nada', async () => {
    confirmSpy.mockReturnValue(false);
    const { result } = renderActions([pendiente, pagado], []);
    await act(() => result.current.handleClearMonth());
    expect(repo.clearFixedMonthly).not.toHaveBeenCalled();
  });
});

// Etapa 2, PR 7: las reglas de Firestore no dejan borrar un fijo pagado. Solo pasa si OTRO dispositivo
// lo pagó y este todavía lo ve pendiente: el servidor rechaza el borrado y la pantalla lo explica.
describe('El servidor rechaza borrar un fijo que ya se pagó en otro dispositivo', () => {
  const denied = () =>
    new FirebaseError('permission-denied', 'Missing or insufficient permissions.');
  const paidElsewhere = /Lo más probable es que ya se pagó en otro dispositivo/;

  it('"Eliminar" lo avisa, quita los demás y suelta la selección', async () => {
    const otro = makeFixed({ id: 'otro', status: 'pending', month: MONTH });
    repo.deleteFixedMonthly.mockRejectedValueOnce(denied());
    const { result, clearSelection } = renderActions([pendiente, otro], [pendiente, otro]);

    await act(() => result.current.handleBulkDelete());

    expect(repo.deleteFixedMonthly).toHaveBeenCalledTimes(2);
    expect(useToastStore.getState().error?.text).toMatch(paidElsewhere);
    expect(clearSelection).toHaveBeenCalled();
  });

  it('"Vaciar mes" lo avisa', async () => {
    repo.clearFixedMonthly.mockRejectedValueOnce(denied());
    const { result } = renderActions([pendiente], []);

    await act(() => result.current.handleClearMonth());

    expect(useToastStore.getState().error?.text).toMatch(paidElsewhere);
  });

  it('otro error al eliminar se avisa con su propio mensaje', async () => {
    repo.deleteFixedMonthly.mockRejectedValueOnce(new FirebaseError('unavailable', 'x'));
    const { result } = renderActions([pendiente], [pendiente]);

    await act(() => result.current.handleBulkDelete());

    expect(useToastStore.getState().error?.text).toMatch(/Sin conexión/);
  });

  it('al sincronizar, el modal recibe ese aviso y no el genérico de permisos', async () => {
    repo.deleteFixedMonthly.mockRejectedValueOnce(denied());
    const { result } = renderActions([pendiente], [], {
      syncDiff: { toAdd: [], toUpdate: [], toRemove: [pendiente] },
    });
    const selection = {
      add: new Set<string>(),
      update: new Set<string>(),
      remove: new Set(['pendiente']),
    };

    await expect(act(() => result.current.handleApplySync(selection))).rejects.toThrow(
      paidElsewhere,
    );
  });
});

describe('Banner de sincronizar', () => {
  it('mientras cargan los datos no olvida que el dueño lo cerró', () => {
    useFixedSyncStore.setState({ dismissedMonths: { [MONTH]: true } });
    const { result } = renderActions([pendiente], [], { syncReady: false });
    expect(result.current.dismissed).toBe(true);
    expect(useFixedSyncStore.getState().dismissedMonths[MONTH]).toBe(true);
  });

  it('con los datos cargados y el mes sin cambios, lo reabre para avisar de cambios nuevos', () => {
    useFixedSyncStore.setState({ dismissedMonths: { [MONTH]: true } });
    renderActions([pendiente], []);
    expect(useFixedSyncStore.getState().dismissedMonths[MONTH]).toBeUndefined();
  });
});

// Etapa 2, PR 3: generar el mes y agregar plantillas necesitan conexión (leen el mes del servidor y
// crean en una transacción). Sin señal, el dueño debe enterarse y nada debe quedar aplicado a medias.
describe('Sin conexión', () => {
  it('"Generar" sin señal avisa que no se pudo', async () => {
    repo.generateFixedMonthly.mockRejectedValueOnce(new Error('Sin conexión'));
    const { result } = renderActions([], []);

    await act(() => result.current.handleGenerate());

    expect(useToastStore.getState().error?.text).toMatch(/No se pudo generar el mes/);
  });

  it('al aplicar la sincronización, si agregar falla no se aplica lo demás', async () => {
    repo.addFixedMonthlyFromTemplates.mockRejectedValueOnce(new Error('Sin conexión'));
    const template = makeTemplate({ id: 'tpl-agua', name: 'Agua' });
    const { result } = renderActions([pendiente], [], {
      syncDiff: {
        toAdd: [template],
        toUpdate: [{ fixed: pendiente, template, changes: [] }],
        toRemove: [],
      } as unknown as Parameters<typeof useFijosActions>[0]['syncDiff'],
    });
    const selection = {
      add: new Set(['tpl-agua']),
      update: new Set(['pendiente']),
      remove: new Set<string>(),
    };

    await expect(act(() => result.current.handleApplySync(selection))).rejects.toThrow();

    expect(repo.updateMonthlyFromTemplate).not.toHaveBeenCalled();
  });
});
