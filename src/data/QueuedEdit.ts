import type { QueuedWrite } from './QueuedWrite';

// Edición o eliminación de un movimiento ya aplicada en el dispositivo (ver `QueuedWrite`).
export interface QueuedEdit extends QueuedWrite {
  // `true` si el movimiento viejo o el nuevo traen aumentos de presupuesto (§5.9): esos se ajustan
  // cuando el servidor confirma, así que quien edita o elimina debería esperar `synced`.
  touchesBudgets: boolean;
}
