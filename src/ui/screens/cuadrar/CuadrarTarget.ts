import type { EntityRef } from '../../../domain/types';

// Qué se va a cuadrar: la entidad y su nombre para el título. La hoja lee la entidad viva (suscripción)
// para mostrar siempre el valor de ahora, no el de cuando se abrió.
export interface CuadrarTarget extends EntityRef {
  name: string;
}
