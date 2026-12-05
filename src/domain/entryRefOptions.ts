// Medios de pago de la pantalla Anotar (CLAUDE.md §16.1, §11). Lógica PURA.
//
// Anotar es el formulario corto: solo ofrece movimientos en PESOS. Las cuentas en divisa (y lo que
// cruza monedas) se anotan desde "Más opciones", con el formulario completo (decisión 2 de la Etapa 1).
// Las deudas son en pesos, así que un abono siempre sale de una cuenta en pesos (§5.1).
import type { Account, EntityRef, TransactionType } from './types';
import type { EntryRefChoices } from './EntryRefChoices';
import type { EntryRefOption } from './EntryRefOption';
import type { EntryRefLists } from './EntryRefLists';
import type { EntryRefSources } from './EntryRefSources';

export type { EntryRefChoices } from './EntryRefChoices';
export type { EntryRefOption } from './EntryRefOption';
export type { EntryRefLists } from './EntryRefLists';
export type { EntryRefSources } from './EntryRefSources';

/** Cuentas de uso diario primero y las de ahorro al final; dentro de cada grupo, su orden. */
function byUseThenOrder(a: Account, b: Account): number {
  return (
    Number(a.savingsBucket) - Number(b.savingsBucket) ||
    a.sortOrder - b.sortOrder ||
    a.name.localeCompare(b.name, 'es')
  );
}

/** Arma las listas de medios: sin archivados ni cuentas en divisa. */
export function buildEntryRefLists({ accounts, cards, loans }: EntryRefSources): EntryRefLists {
  const accountOptions: EntryRefOption[] = accounts
    .filter((account) => !account.archived && !account.foreignCurrency)
    .sort(byUseThenOrder)
    .map((account) => ({ ref: { kind: 'account', id: account.id }, label: account.name }));
  const cardOptions: EntryRefOption[] = cards
    .filter((card) => !card.archived)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'))
    .map((card) => ({ ref: { kind: 'card', id: card.id }, label: `${card.name} (TC)` }));
  const loanOptions: EntryRefOption[] = loans
    .filter((loan) => !loan.archived)
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    .map((loan) => ({ ref: { kind: 'loan', id: loan.id }, label: `${loan.name} (crédito)` }));

  return {
    accounts: accountOptions,
    expenseSources: [...accountOptions, ...cardOptions],
    debts: [...cardOptions, ...loanOptions],
  };
}

/** Qué se elige en cada lado según el tipo de movimiento (§11). */
export function entryRefChoices(
  type: Exclude<TransactionType, 'adjustment'>,
  options: EntryRefLists,
): EntryRefChoices {
  switch (type) {
    case 'expense':
      return { source: options.expenseSources, destination: null };
    case 'income':
      return { source: null, destination: options.accounts };
    case 'transfer':
      return { source: options.accounts, destination: options.accounts };
    case 'debt_payment':
      return { source: options.accounts, destination: options.debts };
  }
}

/**
 * El medio, si está entre los que se ofrecen; si no, null ("sin elegir"). Un medio RECORDADO puede
 * haberse archivado o ser una cuenta en divisa: el selector no lo mostraría y el movimiento se
 * guardaría ahí sin que se note.
 */
export function keepIfOffered(
  ref: EntityRef | null,
  offered: EntryRefOption[] | null,
): EntityRef | null {
  if (!ref || !offered) return null;
  return offered.some((option) => option.ref.kind === ref.kind && option.ref.id === ref.id)
    ? ref
    : null;
}
