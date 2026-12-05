import type { ConceptMemory, ConceptMemoryEntry } from '../../../domain/conceptMemory';
import type { EntryRefLists } from '../../../domain/entryRefOptions';
import type { Category } from '../../../domain/types';

// Lo que la pantalla Anotar calcula de los datos del dueño para su formulario (CLAUDE.md §16.1).
export interface AnotarData {
  categories: Category[]; // de gasto, activas, las más usadas primero
  lists: EntryRefLists;
  memory: ConceptMemory;
  frequents: ConceptMemoryEntry[];
  noAccounts: boolean; // ya cargó y no hay ninguna cuenta en pesos para anotar
}
