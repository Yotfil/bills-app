export interface BudgetTemplateCardProps {
  categoryName: string;
  /** Tope BASE (con lo que arranca cada mes). */
  base: number;
  /** Si el presupuesto aparece en Mes › Presupuestos (§5.9; casilla "Mostrar en Mes"). */
  inChecklist: boolean;
  onToggleChecklist: (value: boolean) => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}
