import type { ConceptMemory, ConceptMemoryEntry } from '../../../domain/conceptMemory';
import type { EntryRefLists } from '../../../domain/entryRefOptions';
import type { SpendingLeft } from '../../../domain/spendingPlan';
import type { Category, EntityRef, Transaction } from '../../../domain/types';

// Lo que la pantalla Anotar calcula de los datos del dueño (CLAUDE.md §16.1): lo que necesita su
// formulario y el contexto que lo rodea.
export interface AnotarData {
  categories: Category[]; // de gasto, activas, las más usadas primero
  lists: EntryRefLists;
  memory: ConceptMemory;
  frequents: ConceptMemoryEntry[];
  noAccounts: boolean; // ya cargó y no hay ninguna cuenta en pesos para anotar
  spending: SpendingLeft | null; // "te queda para gastar este mes"; null mientras carga
  latest: Transaction[]; // "lo último que anotaste", lo más reciente primero
  allCategories: Category[]; // todas, también archivadas: ícono de los movimientos viejos
  nameOf: (ref: EntityRef | null) => string; // nombre de la cuenta, tarjeta o crédito
  missedDay: string | null; // 'YYYY-MM-DD' de ayer si no se anotó nada a mano; null = no avisar
}
