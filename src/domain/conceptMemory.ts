// Memoria de conceptos de la captura (CLAUDE.md §16.1: "captura que aprende sin IA"). Lógica PURA.
//
// La app no adivina: recuerda. De los gastos que el dueño anotó a mano, guarda por cada concepto lo
// que usó la última vez (categoría, medio, monto, antojo) y cuántas veces lo ha usado. Con eso:
// - al escribir un concepto conocido, el formulario se llena solo;
// - al escribir parte de uno, se sugieren coincidencias;
// - los más repetidos aparecen como "Tus frecuentes".
// No se guarda nada nuevo en la base: se calcula de los movimientos existentes.
import { HORMIGA_TAG, type TransactionDraft } from './types';
import type { ConceptMemoryEntry } from './ConceptMemoryEntry';
import type { ConceptMemoryOptions } from './ConceptMemoryOptions';
import type { FrequentConceptsOptions } from './FrequentConceptsOptions';

export type { ConceptMemoryEntry } from './ConceptMemoryEntry';
export type { ConceptMemoryOptions } from './ConceptMemoryOptions';
export type { FrequentConceptsOptions } from './FrequentConceptsOptions';

/** Memoria de conceptos: llave = concepto normalizado. */
export type ConceptMemory = Map<string, ConceptMemoryEntry>;

/**
 * Forma comparable de un concepto: sin tildes, en minúsculas y con espacios simples. Así "Café",
 * "cafe" y " CAFÉ " son el mismo concepto.
 */
export function normalizeConcept(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

/** ¿El movimiento es un gasto que el dueño anotó a mano? (los pagos de fijos los genera la app). */
function isManualExpense(txn: TransactionDraft): boolean {
  return txn.type === 'expense' && txn.fixedMonthlyId === null && txn.categoryId !== null;
}

/** Construye la memoria a partir de los movimientos (en cualquier orden). */
export function buildConceptMemory(
  transactions: TransactionDraft[],
  options: ConceptMemoryOptions,
): ConceptMemory {
  const ignored = new Set((options.ignoredConcepts ?? []).map(normalizeConcept));
  // Orden cronológico ascendente: cada uso pisa los datos "de la última vez". `sort` es estable,
  // así que a igual fecha se respeta el orden recibido.
  const chronological = transactions
    .filter(isManualExpense)
    .map((txn) => ({ txn, millis: options.timeOf(txn) }))
    .sort((a, b) => a.millis - b.millis);

  const memory: ConceptMemory = new Map();
  for (const { txn, millis } of chronological) {
    const key = normalizeConcept(txn.concept);
    if (key === '' || ignored.has(key)) continue;
    const previous = memory.get(key);
    memory.set(key, {
      key,
      concept: txn.concept.trim(),
      count: (previous?.count ?? 0) + 1,
      lastMillis: millis,
      categoryId: txn.categoryId!,
      source: txn.source,
      // Un gasto en divisa guarda su conversión del día: no sirve para prellenar un monto en pesos.
      amount: txn.foreignCurrency ? null : txn.amount,
      hormiga: txn.tags.includes(HORMIGA_TAG),
    });
  }
  return memory;
}

/** Lo recordado de un concepto tal como lo escribió el dueño, o null si es nuevo. */
export function findConcept(memory: ConceptMemory, text: string): ConceptMemoryEntry | null {
  return memory.get(normalizeConcept(text)) ?? null;
}

/** Más usado primero; si empatan, el usado más recientemente. */
function byUse(a: ConceptMemoryEntry, b: ConceptMemoryEntry): number {
  return b.count - a.count || b.lastMillis - a.lastMillis;
}

/**
 * Conceptos que contienen lo que el dueño va escribiendo. Primero los que EMPIEZAN así, luego por
 * uso. El concepto que ya coincide exacto no se sugiere (ese ya llenó el formulario).
 */
export function conceptSuggestions(
  memory: ConceptMemory,
  text: string,
  limit = 3,
): ConceptMemoryEntry[] {
  const query = normalizeConcept(text);
  if (query === '') return [];
  const startsFirst = (entry: ConceptMemoryEntry) => (entry.key.startsWith(query) ? 0 : 1);
  return [...memory.values()]
    .filter((entry) => entry.key !== query && entry.key.includes(query))
    .sort((a, b) => startsFirst(a) - startsFirst(b) || byUse(a, b))
    .slice(0, limit);
}

/** Los conceptos más repetidos, para los botones "Tus frecuentes". */
export function frequentConcepts(
  memory: ConceptMemory,
  { limit = 4, minCount = 2, sinceMillis }: FrequentConceptsOptions = {},
): ConceptMemoryEntry[] {
  return [...memory.values()]
    .filter((entry) => entry.count >= minCount)
    .filter((entry) => sinceMillis === undefined || entry.lastMillis >= sinceMillis)
    .sort(byUse)
    .slice(0, limit);
}
