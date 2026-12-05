import type { Category, EntityRef, Transaction } from '../../../domain/types';

export interface RecentEntriesProps {
  transactions: Transaction[]; // los últimos anotados, ya elegidos y ordenados (dominio)
  categories: Category[]; // todas, también las archivadas: dan el ícono de cada movimiento
  nameOf: (ref: EntityRef | null) => string; // nombre del medio de cada movimiento
  onSelect: (txn: Transaction) => void; // abre el movimiento para editarlo
}
