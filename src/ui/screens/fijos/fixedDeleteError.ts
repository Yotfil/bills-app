import { FirebaseError } from 'firebase/app';
import { describeError } from '../../../lib/firebaseError';

/**
 * Mensaje para un borrado de fijo del mes que falló. Las reglas de Firestore no dejan borrar un fijo
 * PAGADO (Etapa 2, PR 7); la app tampoco lo intenta, así que el servidor casi siempre lo rechaza porque
 * otro dispositivo lo pagó y este todavía lo veía pendiente. El aviso genérico de permisos ("No tienes
 * permiso…") confundiría. Se dice como lo más probable y no como un hecho: el servidor responde lo
 * mismo (`permission-denied`) a una sesión que perdió el acceso. Los datos quedan bien en ambos casos.
 */
export function describeFixedDeleteError(error: unknown): string {
  if (error instanceof FirebaseError && error.code === 'permission-denied') {
    return (
      'El servidor no dejó borrar un fijo. Lo más probable es que ya se pagó en otro dispositivo: ' +
      'en ese caso se conserva y, para quitarlo, primero hay que deshacer su pago.'
    );
  }
  return describeError(error);
}
