import type { Timestamp } from 'firebase/firestore';
import type { EntityRef } from '../domain/types';
import type { QueuedWrite } from './QueuedWrite';

// Un cuadre ya aplicado en el dispositivo (Etapa 2, PR 11). Guarda lo necesario para deshacerlo.
export interface QueuedCuadre extends QueuedWrite {
  entity: EntityRef;
  // El movimiento que creó; null si no había diferencia (solo se marcó la fecha del cuadre).
  transactionId: string | null;
  // La fecha del cuadre anterior, para devolverla al deshacer.
  previousCuadradaAt: Timestamp | null;
}
