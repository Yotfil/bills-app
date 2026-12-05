import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { EntryReminderState } from './EntryReminderState';

export type { EntryReminderState } from './EntryReminderState';

// Recuerda en este dispositivo qué día se cerró el aviso "Ayer no anotaste nada" (CLAUDE.md §16.1).
// Es una comodidad de este navegador (localStorage), no un dato del dueño: si se pierde, el aviso solo
// vuelve a salir.
export const useEntryReminderStore = create<EntryReminderState>()(
  persist(
    (set) => ({
      dismissedDay: null,
      dismiss: (day) => set({ dismissedDay: day }),
    }),
    { name: 'entry-reminder', version: 1 },
  ),
);
