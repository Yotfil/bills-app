import type { ConceptMemoryEntry } from '../../../domain/conceptMemory';

export interface FrequentChipsProps {
  items: ConceptMemoryEntry[];
  iconOf: (categoryId: string) => string;
  onPick: (entry: ConceptMemoryEntry) => void;
}
