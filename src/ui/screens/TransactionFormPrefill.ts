import type { EntityRef } from '../../domain/types';
import type { EntryType } from '../../store/entryPrefsStore';

// Lo que Anotar ya tenía escrito al tocar "Más opciones" (CLAUDE.md §16.1): el formulario completo
// arranca con esto para no volver a escribirlo. Viaja en el estado de la navegación, por eso son
// datos planos (la fecha va como 'YYYY-MM-DD').
export interface TransactionFormPrefill {
  type: EntryType;
  amount: string; // dígitos ('' = vacío)
  concept: string;
  categoryId: string | null;
  source: EntityRef | null;
  destination: EntityRef | null;
  date: string; // 'YYYY-MM-DD'
  hormiga: boolean;
}
