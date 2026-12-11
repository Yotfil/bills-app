// Orden de las categorías en la captura (CLAUDE.md §16.1): las que más usa el dueño, primero.
// Lógica PURA.
import type { Category, TransactionDraft } from './types';

/** Lo mínimo de una categoría para ordenarla. */
type RankableCategory = Pick<Category, 'id' | 'sortOrder' | 'name'>;

/**
 * Ordena las categorías por cantidad de gastos anotados a mano en cada una (los pagos de fijos no
 * cuentan: no los elige el dueño). Si empatan, el orden configurado (`sortOrder`) y luego el nombre.
 * Devuelve una lista nueva. El caller decide la ventana de movimientos (p.ej. los últimos meses).
 */
export function rankCategoriesByUse<C extends RankableCategory>(
  categories: C[],
  transactions: TransactionDraft[],
): C[] {
  const uses = new Map<string, number>();
  for (const txn of transactions) {
    // Los gastos de un cuadre tampoco: no los eligió el dueño al anotar.
    if (txn.type !== 'expense' || txn.fixedMonthlyId !== null || !txn.categoryId || txn.cuadre)
      continue;
    uses.set(txn.categoryId, (uses.get(txn.categoryId) ?? 0) + 1);
  }
  return [...categories].sort(
    (a, b) =>
      (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) ||
      a.sortOrder - b.sortOrder ||
      a.name.localeCompare(b.name, 'es'),
  );
}
