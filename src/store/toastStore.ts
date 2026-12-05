import { create } from 'zustand';
import type { ToastState } from './ToastState';

export type { ToastMessage } from './ToastMessage';

// Aviso breve de la app (CLAUDE.md §16.1: guardar confirma con "Deshacer" sin navegar). No se
// persiste: un aviso viejo no tiene sentido tras recargar.
let nextId = 1;

export const useToastStore = create<ToastState>()((set) => ({
  toast: null,
  error: null,
  show: (text, options = {}) => {
    const tone = options.tone ?? 'info';
    const message = { id: nextId++, text, tone, undo: options.undo ?? null };
    set(tone === 'error' ? { error: message } : { toast: message });
  },
  dismiss: () => set({ toast: null }),
  dismissError: () => set({ error: null }),
}));
