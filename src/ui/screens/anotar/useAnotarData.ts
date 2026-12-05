import { useState } from 'react';
import { useUserCollection } from '../../hooks/useUserCollection';
import { subscribeAccounts } from '../../../data/accountRepository';
import { subscribeCards } from '../../../data/cardRepository';
import { subscribeLoans } from '../../../data/loanRepository';
import { subscribeCategories } from '../../../data/categoryRepository';
import { subscribeTransactions } from '../../../data/transactionRepository';
import { buildConceptMemory, frequentConcepts } from '../../../domain/conceptMemory';
import { rankCategoriesByUse } from '../../../domain/categoryRanking';
import { buildEntryRefLists } from '../../../domain/entryRefOptions';
import { ENTRY_TYPE_LABELS } from '../../../domain/transactionDraft';
import { captureMoment } from '../../../lib/date';
import type { Account, Category, CreditCard, Loan, Transaction } from '../../../domain/types';
import type { AnotarData } from './AnotarData';

const DAY_MS = 86_400_000;
// Las categorías se ordenan por lo que el dueño usa HOY, no por lo de hace un año.
const RANKING_WINDOW_DAYS = 90;
// "Tus frecuentes" son los vigentes: un concepto que no se usa hace dos meses deja de ofrecerse.
const FREQUENT_WINDOW_DAYS = 60;

/** Datos de la pantalla Anotar: medios, categorías por uso y memoria de conceptos (§16.1). */
export function useAnotarData(): AnotarData {
  const accounts = useUserCollection<Account>(subscribeAccounts);
  const cards = useUserCollection<CreditCard>(subscribeCards);
  const loans = useUserCollection<Loan>(subscribeLoans);
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  const { items: transactions } = useUserCollection<Transaction>(subscribeTransactions);

  // Las ventanas de tiempo se miden desde que se abrió la pantalla (basta con esa precisión).
  const [now] = useState(() => Date.now());
  const lists = buildEntryRefLists({
    accounts: accounts.items,
    cards: cards.items,
    loans: loans.items,
  });
  const spendCategories = categories.filter((c) => !c.archived && !c.isSystem);
  const recent = transactions.filter(
    (t) => t.date.toMillis() >= now - RANKING_WINDOW_DAYS * DAY_MS,
  );
  const memory = buildConceptMemory(transactions, {
    // Día del movimiento a la hora en que se anotó: desempata dos gastos del mismo día.
    timeOf: (t) => captureMoment(t.date, t.createdAt),
    // Lo que la app escribe sola cuando el concepto queda vacío no es memoria del dueño.
    ignoredConcepts: [...categories.map((c) => c.name), ...Object.values(ENTRY_TYPE_LABELS)],
  });

  return {
    categories: rankCategoriesByUse(spendCategories, recent),
    lists,
    memory,
    frequents: frequentConcepts(memory, { sinceMillis: now - FREQUENT_WINDOW_DAYS * DAY_MS }),
    noAccounts: !accounts.loading && lists.accounts.length === 0,
  };
}
