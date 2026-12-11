import { useMemo } from 'react';
import { useUserCollection } from './useUserCollection';
import { subscribeCategories } from '../../data/categoryRepository';
import { spendExcludedCategoryIds, type SpendExclusions } from '../../domain/reports';
import type { Category } from '../../domain/types';

/**
 * Categorías cuyos gastos no entran en los reportes de gasto (D6: "Costos del banco"), para las pantallas
 * que no leen ya las categorías. Mientras cargan es un conjunto vacío.
 */
export function useSpendExclusions(): SpendExclusions {
  const { items: categories } = useUserCollection<Category>(subscribeCategories);
  return useMemo(() => spendExcludedCategoryIds(categories), [categories]);
}
