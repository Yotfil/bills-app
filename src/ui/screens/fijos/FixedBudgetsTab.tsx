import { BudgetChecklistCard } from '../budgets/BudgetChecklistCard';
import { HormigaBudgetCard } from '../budgets/HormigaBudgetCard';
import { budgetCapForMonth, budgetManuallyPaid } from '../../../domain/checklistBudgets';
import type { FixedBudgetsTabProps } from './FixedBudgetsTabProps';

// Lista de la vista Presupuestos de Mes (§8.3), interina hasta el PR 4 de la Etapa 3: SOLO los
// presupuestos marcados "Mostrar en Mes", más el tope mensual de antojos. No se pagan con movimiento.
// Los fijos que consumen de un presupuesto ("bolsa") ya no se anidan aquí: se listan con los demás fijos
// en la vista Fijos (D22).
export function FixedBudgetsTab({
  budgets,
  month,
  consumedForCategory,
  categoryName,
  onEditCap,
  onBudgetMarkPaid,
  onBudgetUndoPaid,
}: FixedBudgetsTabProps) {
  return (
    <ul className="flex flex-col gap-2">
      {budgets.map((b) => (
        <BudgetChecklistCard
          key={b.id}
          categoryName={categoryName(b.categoryId) ?? 'Categoría'}
          cap={budgetCapForMonth(b, month)}
          consumed={consumedForCategory(b.categoryId)}
          manuallyPaid={budgetManuallyPaid(b, month)}
          onEditCap={() => onEditCap(b)}
          onMarkPaid={() => onBudgetMarkPaid(b)}
          onUndoPaid={() => onBudgetUndoPaid(b)}
        />
      ))}
      <HormigaBudgetCard month={month} />
    </ul>
  );
}
