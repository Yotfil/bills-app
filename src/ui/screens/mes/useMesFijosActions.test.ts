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
  payFixed: vi.fn(),
  revertFixedPayment: repo.revertFixedPayment,
  updateMonthlyFromTemplate: repo.updateMonthlyFromTemplate,
}));
vi.mock('../../../data/usageTracker', () => ({ track: vi.fn() }));

const MONTH = '2026-12';
const pendiente = makeFixed({ id: 'pendiente', status: 'pending', month: MONTH });

type Deps = Parameters<typeof useMesFijosActions>[0];

function renderActions(state: { syncReady?: boolean; syncDiff?: Deps['syncDiff'] } = {}) {
  const { result } = renderHook(() =>
    useMesFijosActions({
      uid: 'uid-1',
      month: MONTH,
      syncReady: state.syncReady ?? true,
      syncDiff: state.syncDiff ?? { toAdd: [], toUpdate: [], toRemove: [] },
      hasSyncChanges: false,
    }),
  );
  return { result };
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
