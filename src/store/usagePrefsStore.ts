import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { UsagePrefsState } from './UsagePrefsState';

// Identificador corto y aleatorio del dispositivo: distingue celular de computador en el
// registro sin revelar nada del equipo. Se genera una vez y se conserva en localStorage.
function newDeviceId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export const useUsagePrefsStore = create<UsagePrefsState>()(
  persist(
    (set) => ({
      enabled: true, // el dueño pidió medir el uso; se puede apagar en Ajustes
      deviceId: newDeviceId(),
      setEnabled: (enabled) => set({ enabled }),
    }),
    { name: 'usage-prefs' },
  ),
);

// `persist` solo escribe en localStorage cuando hay un `set`. Sin esto, el deviceId recién
// generado nunca se guardaría y cada recarga parecería un dispositivo distinto.
useUsagePrefsStore.setState({});
