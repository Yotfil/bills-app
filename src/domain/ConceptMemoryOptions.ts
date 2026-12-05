import type { TransactionDraft } from './types';

// Opciones para construir la memoria de conceptos (CLAUDE.md §16.1).
export interface ConceptMemoryOptions {
  // Fecha del movimiento en milisegundos. Llega como función para no acoplar el dominio a
  // `Timestamp`; a igual fecha, gana el que viene después en la lista.
  timeOf: (txn: TransactionDraft) => number;
  // Conceptos que la app pone sola cuando el dueño no escribe nada (nombre de la categoría, nombre
  // del tipo): no son memoria del dueño y no deben aparecer como sugerencia ni frecuente.
  ignoredConcepts?: string[];
}
