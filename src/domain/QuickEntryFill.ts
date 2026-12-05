import type { EntityRef } from './types';

// Lo que un concepto recordado aporta al formulario de Anotar (CLAUDE.md §16.1), ya revisado contra
// lo que sigue disponible: `null` = ese dato ya no sirve (categoría archivada, medio que no se ofrece,
// monto que fue en divisa).
export interface QuickEntryFill {
  concept: string;
  categoryId: string | null;
  source: EntityRef | null;
  amount: number | null;
  hormiga: boolean;
}
