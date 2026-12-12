import { useOutletContext } from 'react-router-dom';
import { FixedBudgetsTab } from '../fijos/FixedBudgetsTab';
import { BudgetCapModal } from '../budgets/BudgetCapModal';
import { useMesPresupuestos } from './useMesPresupuestos';
import { budgetCapForMonth } from '../../../domain/checklistBudgets';
import type { MesOutletContext } from './MesOutletContext';

// Vista Presupuestos de Mes (`/mes/presupuestos`). INTERINA: muestra lo mismo que la pestaña
// Presupuestos de la pantalla Fijos anterior (los presupuestos de checklist y el tope de antojos) hasta
// que el PR 4 de la Etapa 3 traiga el plan de gasto variable.
export function MesPresupuestosView() {
  const { month } = useOutletContext<MesOutletContext>();
  const p = useMesPresupuestos(month);

  return (
    <>
      <FixedBudgetsTab
        budgets={p.checklistBudgets}
        month={month}
        consumedForCategory={p.consumedForCategory}
        categoryName={p.categoryName}
        onEditCap={p.setEditingBudgetCap}
        onBudgetMarkPaid={p.handleBudgetMarkPaid}
        onBudgetUndoPaid={p.handleBudgetUndoPaid}
      />

      <BudgetCapModal
        open={!!p.editingBudgetCap}
        categoryName={
          p.editingBudgetCap ? (p.categoryName(p.editingBudgetCap.categoryId) ?? 'Categoría') : ''
        }
        currentValue={p.editingBudgetCap ? budgetCapForMonth(p.editingBudgetCap, month) : 0}
        onConfirm={p.handleEditBudgetCap}
        onClose={() => p.setEditingBudgetCap(null)}
      />
    </>
  );
}
