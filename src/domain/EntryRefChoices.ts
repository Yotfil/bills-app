import type { EntryRefOption } from './EntryRefOption';

// Qué medios se eligen en un tipo de movimiento: `null` = ese lado no aplica (p.ej. un ingreso no
// tiene origen y un gasto no tiene destino).
export interface EntryRefChoices {
  source: EntryRefOption[] | null;
  destination: EntryRefOption[] | null;
}
