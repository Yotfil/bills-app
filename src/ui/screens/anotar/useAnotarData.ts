import { useState } from 'react';
import { useUserCollection } from '../../hooks/useUserCollection';
import { subscribeAccounts } from '../../../data/accountRepository';
import { subscribeCards } from '../../../data/cardRepository';
import { subscribeLoans } from '../../../data/loanRepository';
import { subscribeCategories } from '../../../data/categoryRepository';
import { subscribeTransactions } from '../../../data/transactionRepository';
import { subscribeBudgets } from '../../../data/budgetRepository';
import { buildConceptMemory, frequentConcepts } from '../../../domain/conceptMemory';
import { rankCategoriesByUse } from '../../../domain/categoryRanking';
import { buildEntryRefLists } from '../../../domain/entryRefOptions';
import { ENTRY_TYPE_LABELS } from '../../../domain/transactionDraft';
import { spendExcludedCategoryIds } from '../../../domain/reports';
import { spendingLeft } from '../../../domain/spendingPlan';
import { latestEntries } from '../../../domain/recentEntries';
import { missedEntriesOn } from '../../../domain/entryReminder';
import { buildEntityNameLookup } from '../../../lib/entityRef';
import {
  captureMoment,
  dayKey,
  daysAgoDateInput,
  daysInMonthOf,
  fromDateInputValue,
  transactionPeriodMonth,
} from '../../../lib/date';
import { useTodayKey } from '../../hooks/useTodayKey';
import type {
  Account,
  Budget,
  Category,
  CreditCard,
  Loan,
  Transaction,
} from '../../../domain/types';
import type { AnotarData } from './AnotarData';

const DAY_MS = 86_400_000;
// Las categorías se ordenan por lo que el dueño usa HOY, no por lo de hace un año.
const RANKING_WINDOW_DAYS = 90;
// "Tus frecuentes" son los vigentes: un concepto que no se usa hace dos meses deja de ofrecerse.
const FREQUENT_WINDOW_DAYS = 60;
// "Lo último que anotaste": los últimos 5, como en la maqueta.
const LATEST_COUNT = 5;

/**
 * Datos de la pantalla Anotar (§16.1): medios, categorías por uso y memoria de conceptos para el
 * formulario, y el contexto que lo rodea ("te queda para gastar", lo último que se anotó y el aviso de
 * "ayer no anotaste nada").
 */
export function useAnotarData(): AnotarData {
  const accounts = useUserCollection<Account>(subscribeAccounts);
  const cards = useUserCollection<CreditCard>(subscribeCards);
  const loans = useUserCollection<Loan>(subscribeLoans);
  const { items: categories, loading: categoriesLoading } =
    useUserCollection<Category>(subscribeCategories);
  const { items: transactions, loading: transactionsLoading } =
    useUserCollection<Transaction>(subscribeTransactions);
  const budgets = useUserCollection<Budget>(subscribeBudgets);
  const todayKey = useTodayKey();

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

  // "Te queda para gastar este mes" (regla interina del dueño, ver `spendingPlan.ts`). El mes de cada
  // movimiento es su mes contable, igual que en los presupuestos. Mientras carga no se muestra nada:
  // un $0 o un tope sin gastos serían falsos. Las categorías también: sin ellas, un costo del banco
  // contaría como gasto (D6).
  const today = fromDateInputValue(todayKey).toDate();
  const spending =
    transactionsLoading || budgets.loading || categoriesLoading
      ? null
      : spendingLeft({
          budgets: budgets.items,
          transactions,
          month: todayKey.slice(0, 7),
          monthOf: transactionPeriodMonth,
          excludedCategoryIds: spendExcludedCategoryIds(categories),
          dayOfMonth: today.getDate(),
          daysInMonth: daysInMonthOf(today),
        });

  // Aviso "Ayer no anotaste nada" (lo decide el dominio). Mientras cargan los movimientos no se avisa:
  // con la lista vacía parecería que no hay nada anotado.
  const yesterday = daysAgoDateInput(1, today);
  const missedDay =
    !transactionsLoading && missedEntriesOn(transactions, yesterday, (t) => dayKey(t.date))
      ? yesterday
      : null;

  return {
    categories: rankCategoriesByUse(spendCategories, recent),
    lists,
    memory,
    frequents: frequentConcepts(memory, { sinceMillis: now - FREQUENT_WINDOW_DAYS * DAY_MS }),
    noAccounts: !accounts.loading && lists.accounts.length === 0,
    spending,
    // Manda la hora en que se anotó (`createdAt`; lo pendiente llega con la hora estimada del
    // repositorio). Si aun así faltara, el dominio lo trata como lo más reciente.
    latest: latestEntries(transactions, {
      limit: LATEST_COUNT,
      capturedAt: (t) => (t.createdAt ? t.createdAt.toMillis() : null),
    }),
    allCategories: categories,
    nameOf: buildEntityNameLookup({
      accounts: accounts.items,
      cards: cards.items,
      loans: loans.items,
    }),
    missedDay,
  };
}
