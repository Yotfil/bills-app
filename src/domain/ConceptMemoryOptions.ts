import type { TransactionDraft } from './types';

// Opciones para construir la memoria de conceptos (CLAUDE.md §16.1).
export interface ConceptMemoryOptions<T extends TransactionDraft = TransactionDraft> {
  // Momento del movimiento en milisegundos: define cuál fue "la última vez". Llega como función para
  // no acoplar el dominio a `Timestamp`. Ojo: los gastos anotados a mano guardan la fecha a
  // MEDIODÍA, así que dos del mismo día empatan; la UI debe desempatar con la hora en que se
  // anotaron (`createdAt`). Si aun así empatan, gana el que viene después en la lista.
  timeOf: (txn: T) => number;
  // Conceptos que la app pone sola cuando el dueño no escribe nada: no son memoria del dueño y no
  // deben aparecer como sugerencia ni frecuente. La UI debe pasar los nombres de TODAS las
  // categorías (también las archivadas) y las etiquetas de los tipos (`ENTRY_TYPE_LABELS`).
  // Limitación conocida: si una categoría se renombra, su nombre viejo ya no se conoce.
  ignoredConcepts?: string[];
}
