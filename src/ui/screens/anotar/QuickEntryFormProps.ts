import type { ConceptMemory, ConceptMemoryEntry } from '../../../domain/conceptMemory';
import type { EntryRefLists } from '../../../domain/entryRefOptions';
import type { Category, TransactionDraft } from '../../../domain/types';
import type { TransactionFormPrefill } from '../TransactionFormPrefill';
import type { QuickEntryFormHandle } from './QuickEntryFormHandle';
import type { Ref } from 'react';

export interface QuickEntryFormProps {
  categories: Category[]; // categorías de gasto activas, las más usadas primero
  lists: EntryRefLists; // medios que se ofrecen (solo en pesos)
  memory: ConceptMemory; // lo recordado de cada concepto
  frequents: ConceptMemoryEntry[]; // botones "Tus frecuentes"
  antojoCap: number; // tope POR COMPRA bajo el cual se sugiere antojo
  /** Guarda el movimiento (sin esperar al servidor). `label` es lo que dice el aviso. */
  onSave: (draft: TransactionDraft, label: string) => Promise<void>;
  /** Abre el formulario completo con lo que ya se escribió. */
  onMoreOptions: (prefill: TransactionFormPrefill) => void;
  /** Para que la pantalla pida ponerse al día (aviso de días sin anotar). */
  ref?: Ref<QuickEntryFormHandle>;
}
