import type { Account, CreditCard, Loan } from './types';

// Lo que se necesita para armar los medios de la pantalla Anotar (en cualquier estado: el filtro
// de archivados y de divisa lo hace `buildEntryRefOptions`).
export interface EntryRefSources {
  accounts: Account[];
  cards: CreditCard[];
  loans: Loan[];
}
