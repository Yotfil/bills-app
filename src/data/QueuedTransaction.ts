import type { QueuedWrite } from './QueuedWrite';

// Movimiento nuevo ya aplicado en el dispositivo (ver `QueuedWrite`), con el id que tendrá.
export interface QueuedTransaction extends QueuedWrite {
  id: string;
}
