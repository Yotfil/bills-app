// Repositorio de categorías (CLAUDE.md §6, §8.4). Incluye el SET BASE de 14 categorías más las
// categorías de sistema ("Ajuste / Reconciliación" y "Costos del banco"), la siembra inicial, el
// "asegurar" de las de sistema y el CRUD del usuario.
import { doc, runTransaction, serverTimestamp, type WithFieldValue } from 'firebase/firestore';
import { categoriesCol, CURRENT_SCHEMA_VERSION } from './collections';
import {
  archive,
  create,
  createMany,
  hardDelete,
  listAll,
  subscribeAll,
  unarchive,
  update,
  type CreateInput,
  type UpdateInput,
} from './crud';
import type { Category } from '../domain/types';
import type { NewCategory } from './NewCategory';

export type { NewCategory } from './NewCategory';

/** Id estable de la categoría de sistema de ajustes, útil para la reconciliación (§5.7). */
export const ADJUSTMENT_CATEGORY_NAME = 'Ajuste / Reconciliación';

/**
 * Categoría de sistema de los costos del banco (D6; Etapa 2, PR 10): 4x1000, comisiones, cuota de
 * manejo, intereses y seguros que atrapa Cuadrar. No entra en los reportes de gasto: se ve aparte
 * (`reports.totalBankCosts`).
 */
export const BANK_COSTS_CATEGORY_NAME = 'Costos del banco';

/** Nombre de la categoría base que agrupa las suscripciones (§6), usado por el módulo §15. */
export const SUBSCRIPTIONS_CATEGORY_NAME = 'Suscripciones';

type SeedCategory = CreateInput<Category>;

// Set base (§6). `includeInSpendReports` = true salvo la de sistema. Orden = el del doc.
const BASE_CATEGORIES: Array<Omit<SeedCategory, 'archived' | 'archivedAt' | 'sortOrder'>> = [
  { name: 'Comidas', icon: '🍔', color: '#f97316', isSystem: false, includeInSpendReports: true },
  { name: 'Mercado', icon: '🛒', color: '#22c55e', isSystem: false, includeInSpendReports: true },
  {
    name: 'Transporte',
    icon: '🚗',
    color: '#3b82f6',
    isSystem: false,
    includeInSpendReports: true,
  },
  { name: 'Ocio', icon: '🎭', color: '#a855f7', isSystem: false, includeInSpendReports: true },
  { name: 'Salud', icon: '🩺', color: '#ef4444', isSystem: false, includeInSpendReports: true },
  { name: 'Hogar', icon: '🏠', color: '#14b8a6', isSystem: false, includeInSpendReports: true },
  { name: 'Familia', icon: '👨‍👩‍👧', color: '#ec4899', isSystem: false, includeInSpendReports: true },
  { name: 'Educación', icon: '📚', color: '#6366f1', isSystem: false, includeInSpendReports: true },
  { name: 'Vivienda', icon: '🔑', color: '#0ea5e9', isSystem: false, includeInSpendReports: true },
  { name: 'Servicios', icon: '💡', color: '#eab308', isSystem: false, includeInSpendReports: true },
  {
    name: 'Suscripciones',
    icon: '📺',
    color: '#8b5cf6',
    isSystem: false,
    includeInSpendReports: true,
  },
  { name: 'Vehículo', icon: '🚙', color: '#64748b', isSystem: false, includeInSpendReports: true },
  {
    name: 'Seguridad social',
    icon: '🛡️',
    color: '#0d9488',
    isSystem: false,
    includeInSpendReports: true,
  },
  { name: 'Otros', icon: '📦', color: '#94a3b8', isSystem: false, includeInSpendReports: true },
];

const SYSTEM_CATEGORIES: Array<Omit<SeedCategory, 'archived' | 'archivedAt' | 'sortOrder'>> = [
  // No entra en reportes de gasto (§5.7), para no contaminar "¿en qué se me va?".
  {
    name: ADJUSTMENT_CATEGORY_NAME,
    icon: '⚖️',
    color: '#94a3b8',
    isSystem: true,
    includeInSpendReports: false,
  },
  // Tampoco entra (D6): no es gasto que el dueño decida. Se ve aparte con su propio total.
  {
    name: BANK_COSTS_CATEGORY_NAME,
    icon: '🏦',
    color: '#78716c',
    isSystem: true,
    includeInSpendReports: false,
  },
];

// Id fijo de cada categoría de sistema cuando la crea `ensureSystemCategories`: dos dispositivos que la
// creen a la vez escriben el MISMO documento y no la duplican. (Las que sembró `seedBaseCategories`
// tienen id aleatorio; se reconocen por su nombre.)
const SYSTEM_CATEGORY_IDS: Record<string, string> = {
  [ADJUSTMENT_CATEGORY_NAME]: 'system-adjustment',
  [BANK_COSTS_CATEGORY_NAME]: 'system-bank-costs',
};

// Las de sistema van al final de la lista de categorías.
const SYSTEM_SORT_ORDER_START = 1000;

export const subscribeCategories = (uid: string, onChange: (items: Category[]) => void) =>
  subscribeAll(categoriesCol(uid), onChange);

/**
 * Siembra el set base + la categoría de sistema, solo si el usuario aún no tiene ninguna.
 * Idempotente: pensado para llamarse en el primer login (bootstrap del usuario).
 */
export async function seedBaseCategories(uid: string): Promise<void> {
  const existing = await listAll(categoriesCol(uid));
  if (existing.length > 0) return;

  const all = [...BASE_CATEGORIES, ...SYSTEM_CATEGORIES];
  // Batch atómico: o se siembran TODAS o ninguna. Una siembra parcial dejaba al usuario con
  // categorías faltantes que rompían la plantilla sugerida (bug histórico, 2026-06-25).
  await createMany(
    categoriesCol(uid),
    all.map((cat, index) => ({ ...cat, sortOrder: index, archived: false, archivedAt: null })),
  );
}

/**
 * Las categorías de sistema que le faltan al usuario (función pura), con el id fijo con que se crean.
 * Una de sistema con el mismo nombre ya cuenta, aunque esté archivada: no se duplica.
 */
export function missingSystemCategories(
  existing: Pick<Category, 'name' | 'isSystem'>[],
): Array<{ id: string; data: CreateInput<Category> }> {
  const present = new Set(existing.filter((c) => c.isSystem).map((c) => c.name));
  return SYSTEM_CATEGORIES.map((cat, index) => ({ cat, index }))
    .filter(({ cat }) => !present.has(cat.name))
    .map(({ cat, index }) => ({
      id: SYSTEM_CATEGORY_IDS[cat.name]!,
      data: {
        ...cat,
        sortOrder: SYSTEM_SORT_ORDER_START + index,
        archived: false,
        archivedAt: null,
      },
    }));
}

/**
 * Crea las categorías de sistema que falten (D6). `seedBaseCategories` no hace nada si el usuario ya
 * tiene categorías, así que a quien empezó antes del PR 10 no le aparecería "Costos del banco". Cada una
 * se crea en una transacción con su id fijo: si otro dispositivo ya la creó, no la toca. Necesita
 * conexión (las transacciones leen del servidor). Devuelve cuántas creó.
 */
export async function ensureSystemCategories(uid: string): Promise<number> {
  const col = categoriesCol(uid);
  const missing = missingSystemCategories(await listAll(col));
  if (missing.length === 0) return 0;
  return runTransaction(col.firestore, async (tx) => {
    const refs = missing.map(({ id }) => doc(col, id));
    const snaps = await Promise.all(refs.map((ref) => tx.get(ref))); // lecturas antes de escribir
    let created = 0;
    missing.forEach(({ data }, i) => {
      if (snaps[i]!.exists()) return;
      const payload = {
        ...data,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      } as unknown as WithFieldValue<Category>;
      tx.set(refs[i]!, payload);
      created += 1;
    });
    return created;
  });
}

/** Construye el documento a crear (función pura). Las del usuario sí cuentan en reportes (§6). */
export function buildCategoryCreateInput(input: NewCategory): CreateInput<Category> {
  return {
    name: input.name.trim(),
    icon: input.icon.trim() || '🏷️',
    color: input.color || '#64748b',
    isSystem: false,
    includeInSpendReports: true,
    sortOrder: input.sortOrder ?? 0,
    archived: false,
    archivedAt: null,
  };
}

export const createCategory = (uid: string, input: NewCategory) =>
  create(categoriesCol(uid), buildCategoryCreateInput(input));

// Solo metadatos editables; isSystem / includeInSpendReports no se tocan desde la UI.
export type EditableCategoryFields = Pick<UpdateInput<Category>, 'name' | 'icon' | 'color'>;

export const updateCategory = (uid: string, id: string, data: EditableCategoryFields) =>
  update(categoriesCol(uid), id, data);

export const archiveCategory = (uid: string, id: string) => archive(categoriesCol(uid), id);

export const unarchiveCategory = (uid: string, id: string) => unarchive(categoriesCol(uid), id);

// Borrado físico: solo si la categoría NO tiene movimientos asociados (§8.4).
export const deleteCategory = (uid: string, id: string) => hardDelete(categoriesCol(uid), id);
