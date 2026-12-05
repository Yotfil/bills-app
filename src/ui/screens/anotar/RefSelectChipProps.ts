import type { EntryRefOption } from '../../../domain/entryRefOptions';
import type { EntityRef } from '../../../domain/types';

export interface RefSelectChipProps {
  label: string; // p.ej. "Medio de pago", "Sale de", "Llega a", "Abona a" (también es su nombre accesible)
  field: 'source' | 'destination'; // para el registro de uso (data-field)
  value: EntityRef | null;
  options: EntryRefOption[];
  onChange: (ref: EntityRef | null) => void;
}
