import { useUserCollection } from '../../hooks/useUserCollection';
import { useFixedMonthly } from '../../hooks/useFixedMonthly';
import { useTodayKey } from '../../hooks/useTodayKey';
import {
  groupMesFixeds,
  mesTotals,
  unpaidCountByMonth,
  unpaidFromPastMonths,
} from '../../../domain/mesFixeds';
import { mesUnpaidNote } from '../../../domain/mesNote';
import {
  computeFixedSyncDiff,
  fixedSyncChangeCount,
  hasFixedSyncChanges,
  type FixedSyncDiff,
} from '../../../domain/fixedTemplateSync';
import { subscribeAccounts } from '../../../data/accountRepository';
import { subscribeCards } from '../../../data/cardRepository';
import { subscribeLoans } from '../../../data/loanRepository';
import { subscribeCategories } from '../../../data/categoryRepository';
import { subscribeTransactions } from '../../../data/transactionRepository';
import { subscribeFixedTemplates } from '../../../data/fixedTemplateRepository';
import { subscribeUnpaidFixeds } from '../../../data/fixedMonthlyRepository';
import type {
  Account,
  Category,
  CreditCard,
  EntityRef,
  FixedObligationMonthly,
  FixedObligationTemplate,
  Loan,
  Transaction,
} from '../../../domain/types';

/**
 * Capa de DATOS de la vista Fijos de Mes (§8.3): suscripciones a Firestore y derivados puros del mes
 * (grupos, totales, nota, aviso de meses pasados y diff de sincronización). Sin estado de UI ni
 * handlers: eso vive en `useMesFijosActions`.
 */
export function useMesFijosData(month: string) {
  const currentMonth = useTodayKey().slice(0, 7);
  const { items: monthItems, loading: monthLoading } = useFixedMonthly(month);
  const { items: rawAccounts } = useUserCollection<Account>(subscribeAccounts);
  const { items: rawCards } = useUserCollection<CreditCard>(subscribeCards);
  const { items: rawLoans } = useUserCollection<Loan>(subscribeLoans);
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  const { items: templates, loading: templatesLoading } =
    useUserCollection<FixedObligationTemplate>(subscribeFixedTemplates);
  const { items: transactions } = useUserCollection<Transaction>(subscribeTransactions);
  const { items: unpaidAnyMonth } =
    useUserCollection<FixedObligationMonthly>(subscribeUnpaidFixeds);

  // Al cambiar de mes, `useFixedMonthly` entrega un render con los fijos del mes anterior antes de
  // marcar que carga: esos no son de este mes, así que aún se está cargando.
  const loading = monthLoading || monthItems.some((f) => f.month !== month);
  // Todos los fijos del mes, también los que consumen de un presupuesto ("bolsa"): son pagos con
  // cuenta y día (D22), así que se listan y se cuentan aquí (decisión del dueño, 2026-12-11).
  const fijos = loading ? [] : monthItems;

  const groups = groupMesFixeds(fijos);
  const totals = mesTotals(fijos);
  const note = mesUnpaidNote({ monthFixeds: fijos, month, currentMonth, accounts: rawAccounts });
  // El aviso de meses pasados es de HOY (D16): solo se muestra al mirar el mes en curso.
  const pastUnpaid =
    month === currentMonth
      ? unpaidCountByMonth(unpaidFromPastMonths(unpaidAnyMonth, currentMonth))
      : [];

  const methodLabel = (ref: EntityRef): string => {
    if (ref.kind === 'account') return rawAccounts.find((a) => a.id === ref.id)?.name ?? 'Cuenta';
    if (ref.kind === 'card')
      return `${rawCards.find((c) => c.id === ref.id)?.name ?? 'Tarjeta'} (TC)`;
    return 'Otro';
  };

  const activeTemplates = templates.filter((t) => t.active && !t.archived);
  // Diferencias plantilla→mes (§5.10). Mientras algo carga no hay diff: sin plantillas, todos los
  // fijos del mes parecerían huérfanos y caerían en "Quitar".
  const syncReady = !loading && !templatesLoading;
  const syncDiff: FixedSyncDiff = syncReady
    ? computeFixedSyncDiff(templates, fijos)
    : { toAdd: [], toUpdate: [], toRemove: [] };
  const hasSyncChanges = fijos.length > 0 && hasFixedSyncChanges(syncDiff);
  const syncCount = fixedSyncChangeCount(syncDiff);

  return {
    loading,
    currentMonth,
    fijos,
    groups,
    totals,
    note,
    pastUnpaid,
    methodLabel,
    activeTemplates,
    syncDiff,
    syncReady,
    hasSyncChanges,
    syncCount,
    // Colecciones para los modales (pagar, enlazar, sincronizar).
    accounts: rawAccounts.filter((a) => !a.archived),
    cards: rawCards.filter((c) => !c.archived),
    loans: rawLoans.filter((l) => !l.archived),
    allAccounts: rawAccounts, // con las archivadas: "Ya lo anoté" mira de qué cuenta salió cada movimiento
    allCards: rawCards,
    allLoans: rawLoans,
    categories,
    // Todos los movimientos: "Ya lo anoté" elige entre ellos con qué enlazar un fijo (D2).
    transactions,
  };
}
