import { describe, expect, it } from 'vitest';
import { useEntryPrefsStore } from './entryPrefsStore';

// Preferencias de captura guardadas en localStorage: la forma vieja (v0) recordaba el último tipo y
// un solo medio; la nueva (v1) recuerda el medio de cada tipo (CLAUDE.md §16.1).
type Migrate = (persisted: unknown, version: number) => unknown;
const migrate = useEntryPrefsStore.persist.getOptions().migrate as Migrate;
const card = { kind: 'card', id: 'tc-1' };

describe('entryPrefsStore — migración v0 → v1', () => {
  it('el medio de un gasto viejo pasa a ser el medio recordado de los gastos', () => {
    expect(migrate({ lastType: 'expense', lastSource: card }, 0)).toEqual({
      refsByType: { expense: { source: card, destination: null } },
    });
  });

  it('tras un ingreso (sin medio) arranca sin nada recordado', () => {
    expect(migrate({ lastType: 'income', lastSource: null }, 0)).toEqual({ refsByType: {} });
  });

  it('datos vacíos o rotos no rompen: arranca sin nada recordado', () => {
    expect(migrate(undefined, 0)).toEqual({ refsByType: {} });
    expect(migrate(null, 0)).toEqual({ refsByType: {} });
  });

  it('recuerda el medio y el destino por tipo', () => {
    useEntryPrefsStore.getState().remember('income', { source: null, destination: card as never });
    useEntryPrefsStore.getState().remember('expense', { source: card as never, destination: null });
    const { refsByType } = useEntryPrefsStore.getState();
    expect(refsByType.income?.destination).toEqual(card);
    expect(refsByType.expense?.source).toEqual(card);
  });
});
