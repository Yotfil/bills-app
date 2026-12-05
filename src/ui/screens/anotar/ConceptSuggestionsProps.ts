import type { ConceptMemoryEntry } from '../../../domain/conceptMemory';
import type { EntityRef } from '../../../domain/types';

export interface ConceptSuggestionsProps {
  items: ConceptMemoryEntry[];
  iconOf: (categoryId: string) => string;
  categoryNameOf: (categoryId: string) => string;
  refLabelOf: (ref: EntityRef | null) => string | null;
  onPick: (entry: ConceptMemoryEntry) => void;
}
