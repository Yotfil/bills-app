// Preferencias del registro de uso (cliente puro, en localStorage): si está activo en este
// dispositivo y el identificador anónimo con el que se etiquetan sus eventos.
export interface UsagePrefsState {
  enabled: boolean;
  deviceId: string;
  setEnabled: (enabled: boolean) => void;
}
