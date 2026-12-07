import { FirebaseError } from 'firebase/app';
import { describeError } from '../../../lib/firebaseError';

/**
 * Mensaje para un borrado de fijo del mes que falló. Las reglas de Firestore no dejan borrar un fijo
 * PAGADO (Etapa 2, PR 7); la app tampoco lo intenta, así que el servidor solo lo rechaza cuando otro
 * dispositivo lo pagó y este todavía lo veía pendiente. El aviso genérico de permisos ("No tienes
 * permiso…") confundiría: aquí se dice lo que pasó. Los datos quedan bien: el fijo se conserva.
 */
export function describeFixedDeleteError(error: unknown): string {
  if (error instanceof FirebaseError && error.code === 'permission-denied') {
    return 'Un fijo ya se pagó en otro dispositivo y se conserva. Para quitarlo, primero deshaz su pago.';
  }
  return describeError(error);
}
