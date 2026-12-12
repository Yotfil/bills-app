import { useState } from 'react';
import { useUserCollection } from '../../hooks/useUserCollection';
import { useSessionStore } from '../../../store/sessionStore';
import { useToastStore } from '../../../store/toastStore';
import { budgetStatus } from '../../../domain/reports';
import { transactionPeriodMonth } from '../../../lib/date';
import { describeError } from '../../../lib/firebaseError';
import {
  setBudgetManualPaid,
  setBudgetMonthOverride,
  subscribeBudgets,
} from '../../../data/budgetRepository';
import { subscribeCategories } from '../../../data/categoryRepository';
import { subscribeTransactions } from '../../../data/transactionRepository';
import type { Budget, Category, Transaction } from '../../../domain/types';

/**
 * Datos y acciones de la vista Presupuestos de Mes, INTERINA hasta el PR 4 de la Etapa 3: los
 * presupuestos de checklist ("Mostrar en Mes") con lo consumido en el mes, editar el tope de este mes
 * y "ya estaba pagado". El PR 4 la reemplaza por el plan de gasto variable con "Todo lo demás".
 */
export function useMesPresupuestos(month: string) {
  const uid = useSessionStore((s) => s.user?.uid);
  const showToast = useToastStore((s) => s.show);
  const { items: budgets } = useUserCollection<Budget>(subscribeBudgets);
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  const { items: transactions } = useUserCollection<Transaction>(subscribeTransactions);
  // Presupuesto cuyo tope de ESTE mes se está editando (override por mes). El tope vive en el `Budget`.
  const [editingBudgetCap, setEditingBudgetCap] = useState<Budget | null>(null);

  // Consumo de presupuesto: por MES CONTABLE (periodMonth), no por la fecha de caja (§5.9).
  const monthTxns = transactions.filter((t) => transactionPeriodMonth(t) === month);
  const consumedForCategory = (categoryId: string) =>
    budgetStatus(monthTxns, categoryId, 0).consumed;
  const categoryName = (id: string) => categories.find((c) => c.id === id)?.name;

  const checklistBudgets = budgets
    .filter((b) => !b.archived && b.active && b.inChecklist)
    .sort((a, b) =>
      (categoryName(a.categoryId) ?? '').localeCompare(categoryName(b.categoryId) ?? '', 'es'),
    );

  // Editar el tope de un presupuesto para ESTE mes (override): no toca la base ni otros meses.
  async function handleEditBudgetCap(amount: number) {
    if (!uid || !editingBudgetCap) return;
    await setBudgetMonthOverride(uid, editingBudgetCap.id, month, amount);
  }

  // "Ya estaba pagado (sin movimiento)" y su contrario. Si la escritura falla, se avisa.
  function setManualPaid(budget: Budget, paid: boolean) {
    if (!uid) return;
    setBudgetManualPaid(uid, budget.id, month, paid).catch((err: unknown) =>
      showToast(`No se pudo guardar el cambio: ${describeError(err)}`, { tone: 'error' }),
    );
  }

  return {
    checklistBudgets,
    consumedForCategory,
    categoryName,
    editingBudgetCap,
    setEditingBudgetCap,
    handleEditBudgetCap,
    handleBudgetMarkPaid: (budget: Budget) => setManualPaid(budget, true),
    handleBudgetUndoPaid: (budget: Budget) => setManualPaid(budget, false),
  };
}
