import type { TransactionDraft } from './types';

// Opciones para elegir "lo último que anotaste" (CLAUDE.md §16.1).
export interface LatestEntriesOptions<T extends TransactionDraft = TransactionDraft> {
  limit: number; // cuántos movimientos mostrar
  // Momento en que se anotó cada movimiento, en milisegundos (la UI pasa `createdAt`). `null` =
  // el servidor aún no lo confirma: es lo último que se anotó. Llega como función para no acoplar
  // el dominio a `Timestamp`.
  capturedAt: (txn: T) => number | null;
}
