// Formulario de la pantalla Anotar (CLAUDE.md §16.1; maqueta: `anotar()` y `refreshForm()`).
// Lógica PURA: el reducer guarda lo que el dueño va eligiendo; lo que se puede calcular (la
// sugerencia de antojo, si un medio sigue siendo válido) se deriva al leer, para que nunca quede viejo.
//
// Reglas de la captura que aprende sin IA:
// - Escribir un concepto conocido llena la CATEGORÍA (no el monto ni el medio), salvo que el dueño ya
//   la haya elegido a mano.
// - Tocar un frecuente o una sugerencia llena todo, pero NO guarda: los montos no son fijos. Un monto
//   que el dueño ya escribió se respeta (el recuerdo solo llena el monto vacío).
// - El antojo se sugiere solo hasta que el dueño lo toca.
// - Al guardar, el formulario queda listo para el siguiente con el mismo tipo, medios y fecha.
import { suggestAntojo } from './antojo';
import {
  entryRefChoices,
  keepIfOffered,
  type EntryRefLists,
  type EntryRefOption,
} from './entryRefOptions';
import { defaultConcept } from './transactionDraft';
import type { ConceptMemoryEntry } from './ConceptMemoryEntry';
import type { ManualEntryInput } from './ManualEntryInput';
import type { QuickEntryBuildContext } from './QuickEntryBuildContext';
import type { QuickEntryFill } from './QuickEntryFill';
import type {
  QuickEntryAction,
  QuickEntryBlocker,
  QuickEntryRefs,
  QuickEntryState,
} from './QuickEntryState';

export type { QuickEntryBuildContext } from './QuickEntryBuildContext';
export type { QuickEntryFill } from './QuickEntryFill';
export type {
  DaysAgo,
  QuickEntryAction,
  QuickEntryBlocker,
  QuickEntryRefs,
  QuickEntryState,
  QuickEntryType,
} from './QuickEntryState';

/** Formulario vacío: siempre abre en Gasto y hoy, con el medio recordado de los gastos. */
export function initialQuickEntry(refs: QuickEntryRefs | null): QuickEntryState {
  return {
    type: 'expense',
    amount: '',
    concept: '',
    categoryId: null,
    categoryTouched: false,
    categoryFromConcept: false,
    source: refs?.source ?? null,
    destination: refs?.destination ?? null,
    antojoChoice: null,
    daysAgo: 0,
  };
}

export function quickEntryReducer(
  state: QuickEntryState,
  action: QuickEntryAction,
): QuickEntryState {
  switch (action.kind) {
    case 'type':
      // Re-tocar el tipo activo no debe pisar el medio que el dueño ya cambió a mano.
      if (action.type === state.type) return state;
      // Trae lo recordado de ESE tipo. Sin nada recordado se conserva el origen (puede servir) y se
      // limpia el destino: el de otro tipo no aplica (un ingreso llega a una cuenta, un abono a una deuda).
      return {
        ...state,
        type: action.type,
        source: action.refs ? action.refs.source : state.source,
        destination: action.refs?.destination ?? null,
      };
    case 'amount':
      return { ...state, amount: action.amount };
    case 'concept': {
      const remembered = action.remembered?.categoryId;
      if (remembered && !state.categoryTouched) {
        return {
          ...state,
          concept: action.concept,
          categoryId: remembered,
          categoryFromConcept: true,
        };
      }
      // El concepto dejó de ser uno conocido. Si la categoría la había puesto un concepto por el que
      // solo se pasó al escribir ("Gas" camino a "Gasolina"), se quita: no es la de lo que se anota.
      const dropCategory = state.categoryFromConcept && !remembered;
      return {
        ...state,
        concept: action.concept,
        categoryId: dropCategory ? null : state.categoryId,
        categoryFromConcept: dropCategory ? false : state.categoryFromConcept,
      };
    }
    case 'pick':
      // Lo que ya no sirve del recuerdo (categoría archivada, monto en divisa, medio que no se ofrece)
      // no borra lo que había. El monto ya escrito manda: en pantalla se escribe antes que el concepto,
      // y tocar la sugerencia no debe cambiarlo en silencio por el de la última vez.
      return {
        ...state,
        concept: action.fill.concept,
        categoryId: action.fill.categoryId ?? state.categoryId,
        categoryTouched: action.fill.categoryId ? false : state.categoryTouched,
        // Elegida de la lista, no escrita de paso: retocar luego el concepto no la quita.
        categoryFromConcept: action.fill.categoryId ? false : state.categoryFromConcept,
        source: action.fill.source ?? state.source,
        amount:
          state.amount === '' && action.fill.amount !== null
            ? String(action.fill.amount)
            : state.amount,
        // El antojo vuelve a sugerirse solo: el concepto ya es conocido y manda lo aprendido de él. Si
        // quedara marcado, cambiar luego el concepto guardaría la etiqueta del recuerdo anterior.
        antojoChoice: null,
      };
    case 'category':
      return {
        ...state,
        categoryId: action.categoryId,
        categoryTouched: true,
        categoryFromConcept: false,
      };
    case 'source':
      return { ...state, source: action.ref };
    case 'destination':
      return { ...state, destination: action.ref };
    case 'daysAgo':
      return { ...state, daysAgo: action.daysAgo };
    case 'antojo':
      return { ...state, antojoChoice: action.value };
    case 'saved':
      // Listo para el siguiente: conserva tipo, medios y fecha (para ponerse al día anotando varios).
      return {
        ...initialQuickEntry({ source: state.source, destination: state.destination }),
        type: state.type,
        daysAgo: state.daysAgo,
      };
  }
}

/** Lo recordado de un concepto, sin lo que ya no está disponible (categoría archivada, medio no ofrecido). */
export function fillFromMemory(
  entry: ConceptMemoryEntry,
  categoryIds: string[],
  sources: EntryRefOption[],
): QuickEntryFill {
  return {
    concept: entry.concept,
    categoryId: categoryIds.includes(entry.categoryId) ? entry.categoryId : null,
    source: keepIfOffered(entry.source, sources),
    amount: entry.amount,
  };
}

/** El estado con los medios que de verdad se ofrecen en su tipo (los demás cuentan como sin elegir). */
export function withUsableRefs(state: QuickEntryState, lists: EntryRefLists): QuickEntryState {
  const choices = entryRefChoices(state.type, lists);
  return {
    ...state,
    source: keepIfOffered(state.source, choices.source),
    destination: keepIfOffered(state.destination, choices.destination),
  };
}

/** Qué falta para poder guardar, o null si ya se puede (reglas de §11). Recibe medios ya válidos. */
export function quickEntryBlocker(state: QuickEntryState): QuickEntryBlocker | null {
  if (!(Number(state.amount) > 0)) return 'amount';
  switch (state.type) {
    case 'expense':
      if (!state.categoryId) return 'category';
      return state.source ? null : 'source';
    case 'income':
      return state.destination ? null : 'destination';
    case 'transfer':
    case 'debt_payment':
      if (!state.source) return 'source';
      if (!state.destination) return 'destination';
      if (state.type === 'transfer' && state.source.id === state.destination.id) {
        return 'same_account';
      }
      return null;
  }
}

/**
 * ¿El movimiento va como antojo? Solo en un gasto. Lo que el dueño marcó manda; si no marcó nada, se
 * sugiere: lo aprendido del concepto (`remembered`) y, si es nuevo, un monto bajo el tope por compra.
 */
export function effectiveAntojo(
  state: QuickEntryState,
  remembered: boolean | null,
  cap: number,
): boolean {
  if (state.type !== 'expense') return false;
  if (state.antojoChoice !== null) return state.antojoChoice;
  return suggestAntojo({ amount: Number(state.amount) || 0, cap, remembered });
}

/** Arma la intención del dueño para `buildManualTransactionDraft`, con lo que cada tipo usa (§11). */
export function buildQuickEntryInput(
  state: QuickEntryState,
  { date, categoryName, antojo }: QuickEntryBuildContext,
): ManualEntryInput {
  const isExpense = state.type === 'expense';
  return {
    type: state.type,
    amount: Number(state.amount),
    date,
    concept: state.concept.trim() || defaultConcept(state.type, categoryName),
    categoryId: isExpense ? state.categoryId : null,
    source: state.type === 'income' ? null : state.source,
    destination: isExpense ? null : state.destination,
    hormiga: isExpense && antojo,
    note: null,
  };
}
