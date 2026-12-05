import type { EntityRef } from '../domain/types';

// De dónde salió y a dónde llegó el último movimiento de un tipo, para prellenar el siguiente.
export interface RememberedRefs {
  source: EntityRef | null;
  destination: EntityRef | null;
}
