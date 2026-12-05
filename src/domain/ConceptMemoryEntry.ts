import type { EntityRef } from './types';

// Lo que la app recuerda de un concepto escrito por el dueño (CLAUDE.md §16.1): sale de sus propios
// movimientos, sin IA. Los datos "de la última vez" son los del uso más reciente.
export interface ConceptMemoryEntry {
  key: string; // concepto normalizado (sin tildes, minúsculas): la llave de búsqueda
  concept: string; // como lo escribió la última vez (para mostrarlo)
  count: number; // cuántas veces lo ha anotado
  lastMillis: number; // fecha del último uso
  categoryId: string; // categoría de la última vez
  source: EntityRef | null; // medio de pago de la última vez
  amount: number | null; // monto COP de la última vez; null si fue en divisa (no sirve de prellenado)
  hormiga: boolean; // si la última vez fue antojo
}
