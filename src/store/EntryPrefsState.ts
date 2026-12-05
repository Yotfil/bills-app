import type { ManualEntryInput } from '../domain/ManualEntryInput';
import type { RememberedRefs } from './RememberedRefs';

// Tipos que se anotan a mano (el ajuste nace de reconciliar).
export type EntryType = ManualEntryInput['type'];

// Preferencias de captura para reducir fricción (CLAUDE.md §5.4, §16.1): recuerda el medio de pago
// (y el destino) del último movimiento DE CADA TIPO. El formulario siempre abre en Gasto: recordar
// el tipo hacía que, tras anotar un ingreso, el siguiente "+" abriera en Ingreso y sin medio.
export interface EntryPrefsState {
  refsByType: Partial<Record<EntryType, RememberedRefs>>;
  remember: (type: EntryType, refs: RememberedRefs) => void;
}
