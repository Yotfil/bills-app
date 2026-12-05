import { create } from 'zustand';
import type { ToastState } from './ToastState';

export type { ToastMessage } from './ToastMessage';

// Aviso breve de la app (CLAUDE.md §16.1: guardar confirma con "Deshacer" sin navegar). No se
// persiste: un aviso viejo no tiene sentido tras recargar.
let nextId = 1;

export const useToastStore = create<ToastState>()((set) => ({
  toast: null,
  show: (text, options = {}) =>
    set({
      toast: { id: nextId++, text, tone: options.tone ?? 'info', undo: options.undo ?? null },
    }),
  dismiss: () => set({ toast: null }),
}));
