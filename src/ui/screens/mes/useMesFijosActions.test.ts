import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { FirebaseError } from 'firebase/app';
import { useMesFijosActions } from './useMesFijosActions';
import { makeFixed, makeTemplate } from '../../../domain/__tests__/fixtures';
import { useToastStore } from '../../../store/toastStore';
import { useFixedSyncStore } from '../../../store/fixedSyncStore';

// Acciones de la vista Fijos de Mes (CLAUDE.md §8.3): lo que hace la pantalla con cada escritura. La
// hoja de acciones en sí (qué ofrece cada fijo) se prueba en `MesFijosView.test.tsx`.
const repo = vi.hoisted(() => ({
  deleteFixedMonthly: vi.fn(async () => {}),
  payFixed: vi.fn(async () => {}),
  revertFixedPayment: vi.fn(async () => {}),
  generateFixedMonthly: vi.fn(),
  addFixedMonthlyFromTemplates: vi.fn(),
  updateMonthlyFromTemplate: vi.fn(),
}));
vi.mock('../../../data/fixedMonthlyRepository', () => ({
  addFixedMonthlyFromTemplates: repo.addFixedMonthlyFromTemplates,
  deleteFixedMonthly: repo.deleteFixedMonthly,
  generateFixedMonthly: repo.generateFixedMonthly,
  linkFixedToTransaction: vi.fn(),
  markFixedApplicable: vi.fn(),
  markFixedNotApplicable: vi.fn(),
  payFixed: repo.payFixed,
  revertFixedPayment: repo.revertFixedPayment,
  updateMonthlyFromTemplate: repo.updateMonthlyFromTemplate,
}));
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));

const MONTH = '2026-12';
const pendiente = makeFixed({ id: 'pendiente', status: 'pending', month: MONTH });

type Deps = Parameters<typeof useMesFijosActions>[0];
type State = Partial<Pick<Deps, 'loading' | 'fijos' | 'syncReady' | 'syncDiff'>>;

const depsFor = (state: State): Deps => ({
  uid: 'uid-1',
  month: MONTH,
  loading: state.loading ?? false,
  fijos: state.fijos ?? [pendiente],
  syncReady: state.syncReady ?? true,
  syncDiff: state.syncDiff ?? { toAdd: [], toUpdate: [], toRemove: [] },
  hasSyncChanges: false,
});

function renderActions(state: State = {}) {
  return renderHook((current: State) => useMesFijosActions(depsFor(current)), {
    initialProps: state,
  });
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

// Etapa 2, PR 7: las reglas de Firestore no dejan borrar un fijo pagado. Solo pasa si OTRO dispositivo
// lo pagó y este todavía lo ve pendiente: el servidor rechaza el borrado y la pantalla lo explica.
describe('El servidor rechaza borrar un fijo que ya se pagó en otro dispositivo', () => {
  const denied = () =>
    new FirebaseError('permission-denied', 'Missing or insufficient permissions.');
  const paidElsewhere = /Lo más probable es que ya se pagó en otro dispositivo/;

  it('"Eliminar del mes" lo avisa', async () => {
    repo.deleteFixedMonthly.mockRejectedValueOnce(denied());
    const { result } = renderActions();

    await act(() => result.current.handleDelete(pendiente));

    expect(repo.deleteFixedMonthly).toHaveBeenCalledWith('uid-1', pendiente);
    expect(useToastStore.getState().error?.text).toMatch(paidElsewhere);
  });

  it('otro error al eliminar se avisa con su propio mensaje', async () => {
    repo.deleteFixedMonthly.mockRejectedValueOnce(new FirebaseError('unavailable', 'x'));
    const { result } = renderActions();

    await act(() => result.current.handleDelete(pendiente));

    expect(useToastStore.getState().error?.text).toMatch(/Sin conexión/);
  });

  it('al sincronizar, el modal recibe ese aviso y no el genérico de permisos', async () => {
    repo.deleteFixedMonthly.mockRejectedValueOnce(denied());
    const { result } = renderActions({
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

// La hoja y el modal de pago se abren con el fijo que había en pantalla. Si mientras están abiertos lo
// paga el auto-pago u otro dispositivo, no se debe pagar otra vez ni dejar la hoja colgada.
describe('El fijo cambia mientras su hoja o su pago están abiertos', () => {
  const input = { amount: 230_000, paymentMethod: pendiente.paymentMethod };
  const yaPagado = { ...pendiente, status: 'paid' as const, transactionId: 'txn-auto' };

  it('pagar usa la copia viva del fijo', async () => {
    const actualizado = { ...pendiente, budgetedAmount: 999 };
    const { result, rerender } = renderActions();
    act(() => result.current.openPay(pendiente));
    rerender({ fijos: [actualizado] });

    await act(() => result.current.handlePay(input));

    expect(repo.payFixed).toHaveBeenCalledWith('uid-1', actualizado, input);
  });

  it('si ya lo pagaron mientras el modal estaba abierto, no lo paga otra vez y lo avisa', async () => {
    const { result, rerender } = renderActions();
    act(() => result.current.openPay(pendiente));
    rerender({ fijos: [yaPagado] });

    await expect(act(() => result.current.handlePay(input))).rejects.toThrow(
      /ya no está pendiente/,
    );

    expect(repo.payFixed).not.toHaveBeenCalled();
  });

  it('si lo quitaron del mes mientras el modal estaba abierto, tampoco lo paga', async () => {
    const { result, rerender } = renderActions();
    act(() => result.current.openPay(pendiente));
    rerender({ fijos: [] });

    await expect(act(() => result.current.handlePay(input))).rejects.toThrow(
      /ya no está pendiente/,
    );

    expect(repo.payFixed).not.toHaveBeenCalled();
  });

  it('la hoja muestra la copia viva del fijo', () => {
    const { result, rerender } = renderActions();
    act(() => result.current.openSheet(pendiente));
    expect(result.current.selected).toBe(pendiente);

    rerender({ fijos: [yaPagado] });
    expect(result.current.selected).toBe(yaPagado);
  });

  it('si el fijo desaparece la hoja se cierra, y no se reabre sola si vuelve', () => {
    const { result, rerender } = renderActions();
    act(() => result.current.openSheet(pendiente));

    rerender({ fijos: [] });
    expect(result.current.selected).toBeNull();

    rerender({ fijos: [pendiente] }); // vuelve con la sincronización (mismo id)
    expect(result.current.selected).toBeNull();
  });

  it('mientras carga el mes no da la hoja por cerrada', () => {
    const { result, rerender } = renderActions();
    act(() => result.current.openSheet(pendiente));

    rerender({ loading: true, fijos: [] });
    rerender({ fijos: [pendiente] });
    expect(result.current.selected).toBe(pendiente);
  });
});

describe('Banner de sincronizar', () => {
  it('mientras cargan los datos no olvida que el dueño lo cerró', () => {
    useFixedSyncStore.setState({ dismissedMonths: { [MONTH]: true } });
    const { result } = renderActions({ syncReady: false });
    expect(result.current.dismissed).toBe(true);
    expect(useFixedSyncStore.getState().dismissedMonths[MONTH]).toBe(true);
  });

  it('con los datos cargados y el mes sin cambios, lo reabre para avisar de cambios nuevos', () => {
    useFixedSyncStore.setState({ dismissedMonths: { [MONTH]: true } });
    renderActions();
    expect(useFixedSyncStore.getState().dismissedMonths[MONTH]).toBeUndefined();
  });
});

// Etapa 2, PR 3: generar el mes y agregar plantillas necesitan conexión (leen el mes del servidor y
// crean en una transacción). Sin señal, el dueño debe enterarse y nada debe quedar aplicado a medias.
describe('Sin conexión', () => {
  it('"Generar" sin señal avisa que no se pudo', async () => {
    repo.generateFixedMonthly.mockRejectedValueOnce(new Error('Sin conexión'));
    const { result } = renderActions();

    await act(() => result.current.handleGenerate());

    expect(useToastStore.getState().error?.text).toMatch(/No se pudo generar el mes/);
  });

  it('al aplicar la sincronización, si agregar falla no se aplica lo demás', async () => {
    repo.addFixedMonthlyFromTemplates.mockRejectedValueOnce(new Error('Sin conexión'));
    const template = makeTemplate({ id: 'tpl-agua', name: 'Agua' });
    const { result } = renderActions({
      syncDiff: {
        toAdd: [template],
        toUpdate: [{ fixed: pendiente, template, changes: [] }],
        toRemove: [],
      } as unknown as Deps['syncDiff'],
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
