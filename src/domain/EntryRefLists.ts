import type { EntryRefOption } from './EntryRefOption';

// Listas de medios de la pantalla Anotar (CLAUDE.md §16.1), ya filtradas y ordenadas.
export interface EntryRefLists {
  accounts: EntryRefOption[]; // cuentas en pesos y activas
  expenseSources: EntryRefOption[]; // de dónde sale un gasto: cuentas en pesos y tarjetas
  debts: EntryRefOption[]; // a qué se abona: tarjetas y créditos
}
