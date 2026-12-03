import type { UsageEvent } from './UsageEvent';

// Eventos de uso de UN día en UN dispositivo. Es la unidad que se guarda en Firestore
// (un documento por día y dispositivo) y la que se exporta.
export interface UsageDay {
  day: string; // 'YYYY-MM-DD' (hora local del dispositivo)
  deviceId: string;
  appVersion: string;
  events: UsageEvent[];
}
