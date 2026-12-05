import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { EntityRef } from '../domain/types';
import type { EntryPrefsState } from './EntryPrefsState';

export type { EntryType } from './EntryPrefsState';
export type { RememberedRefs } from './RememberedRefs';

/** Forma guardada antes de la versión 1: un solo medio y el último tipo usado. */
type EntryPrefsV0 = {
  lastSource?: EntityRef | null;
  lastType?: string;
};

// Preferencias de captura (CLAUDE.md §5.4). Se persisten en localStorage para que sobrevivan
// recargas. Es estado de cliente puro (no toca reglas de negocio).
export const useEntryPrefsStore = create<EntryPrefsState>()(
  persist(
    (set) => ({
      refsByType: {},
      remember: (type, refs) => set((s) => ({ refsByType: { ...s.refsByType, [type]: refs } })),
    }),
    {
      name: 'entry-prefs',
      version: 1,
      // v0 → v1: el medio guardado solo sirve si venía de un gasto (tras un ingreso quedaba en null).
      migrate: (persisted, version) => {
        if (version >= 1) return persisted as EntryPrefsState;
        const old = (persisted ?? {}) as EntryPrefsV0;
        const keepSource = old.lastType === 'expense' && old.lastSource;
        return {
          refsByType: keepSource ? { expense: { source: old.lastSource!, destination: null } } : {},
        } as EntryPrefsState;
      },
    },
  ),
);
