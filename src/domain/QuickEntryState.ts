import type { ManualEntryInput } from './ManualEntryInput';
import type { EntityRef } from './types';
import type { QuickEntryFill } from './QuickEntryFill';

/** Tipos que se anotan en la pantalla Anotar (el ajuste nace de reconciliar). */
export type QuickEntryType = ManualEntryInput['type'];

/** Hoy, ayer o anteayer: lo que cubre la fecha rápida de Anotar (más atrás, "Más opciones"). */
export type DaysAgo = 0 | 1 | 2;

/** Medios recordados de un tipo de movimiento. */
export type QuickEntryRefs = Pick<QuickEntryState, 'source' | 'destination'>;

/** Por qué todavía no se puede guardar (el botón Guardar queda apagado). */
export type QuickEntryBlocker = 'amount' | 'category' | 'source' | 'destination' | 'same_account';

/** Lo que el dueño hace en el formulario de Anotar. */
export type QuickEntryAction =
  | { kind: 'type'; type: QuickEntryType; refs: QuickEntryRefs | null }
  | { kind: 'amount'; amount: string }
  | { kind: 'concept'; concept: string; remembered: QuickEntryFill | null }
  | { kind: 'pick'; fill: QuickEntryFill }
  | { kind: 'category'; categoryId: string }
  | { kind: 'source'; ref: EntityRef | null }
  | { kind: 'destination'; ref: EntityRef | null }
  | { kind: 'daysAgo'; daysAgo: DaysAgo }
  | { kind: 'antojo'; value: boolean }
  | { kind: 'saved' };

// Lo que el dueño lleva escrito y elegido en la pantalla Anotar (CLAUDE.md §16.1).
export interface QuickEntryState {
  type: QuickEntryType;
  amount: string; // dígitos del monto en pesos ('' = vacío)
  concept: string; // tal como lo escribe
  categoryId: string | null; // solo cuenta en un gasto
  categoryTouched: boolean; // la eligió a mano: escribir un concepto ya no la cambia
  categoryFromConcept: boolean; // la llenó el concepto que se va escribiendo: si deja de coincidir, se quita
  source: EntityRef | null; // de dónde sale (gasto, transferencia, abono)
  destination: EntityRef | null; // a dónde llega (ingreso, transferencia) o qué deuda baja (abono)
  antojoChoice: boolean | null; // lo marcó a mano; null = se sugiere solo
  daysAgo: DaysAgo; // se conserva al guardar, para ponerse al día anotando varios
}
