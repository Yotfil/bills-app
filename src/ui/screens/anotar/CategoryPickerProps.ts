import type { Category } from '../../../domain/types';

export interface CategoryPickerProps {
  categories: Category[]; // ya ordenadas por uso (las más usadas primero)
  value: string | null;
  onChange: (categoryId: string) => void;
}
