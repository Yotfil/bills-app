// Cuadrar con motivo (CLAUDE.md §5.7, §16.1; Etapa 2, PR 10, D5 y D15). Funciones puras.
//
// POR QUÉ: el reconciliar de siempre crea un ajuste por toda diferencia contra el banco, y un ajuste no
// dice qué pasó. Cuadrar pregunta a qué se debió: lo explicado queda como el movimiento normal que es (un
// gasto, un costo del banco, un ingreso, una devolución) y cuenta en los reportes como tal. Solo "No sé"
// queda como ajuste, marcado como "sin explicar" (D7, domain/unexplained.ts).
//
// La diferencia se calcula contra la CACHÉ, como el reconciliar de siempre (D15): si la caché de la
// entidad no coincide con sus movimientos, la hoja ofrece "Recalcular" antes (cuadreNeedsRecalculation).
import { foreignToCop } from './currencyConversion';
import { buildForeignReconcileNote, roundForeign } from './foreignLedger';
import type { AdjustmentDirection, CuadreReason, EntityRef, TransactionDraft } from './types';
import type { BuildCuadreInput } from './BuildCuadreInput';
import type { CuadreContext } from './CuadreContext';
import type { CuadreSubject } from './CuadreSubject';
import type { RecalculationPlan } from './RecalculationPlan';

export type { BuildCuadreInput } from './BuildCuadreInput';
export type { CuadreContext } from './CuadreContext';
export type { CuadreSubject } from './CuadreSubject';

/** Concepto con que queda cada movimiento en el Registro. */
const CONCEPTS: Record<CuadreReason, string> = {
  unrecorded_expense: 'Gasto que no anoté',
  bank_cost: 'Costos del banco',
  income: 'Ingreso o rendimiento',
  card_refund: 'Devolución o cashback',
  unknown: 'Diferencia sin explicar',
};

/**
 * Hacia dónde va la diferencia: 'increase' si el valor real es mayor que el registrado, 'decrease' si es
 * menor, null si coinciden. Redondea a centavos para que el ruido de coma flotante de una divisa no sea
 * una diferencia (en pesos, que son enteros, no cambia nada).
 */
export function cuadreDirection(registered: number, real: number): AdjustmentDirection | null {
  const diff = roundForeign(real - registered);
  if (diff === 0) return null;
  return diff > 0 ? 'increase' : 'decrease';
}

/**
 * Motivos que se ofrecen según qué se cuadra y hacia dónde va la diferencia (la tabla de D5), en el orden
 * en que se muestran. "No sé" siempre está y va al final.
 *   - Cuenta, falta plata: gasto que no anoté · costo del banco (comisión, 4x1000, cuota de manejo).
 *   - Cuenta, sobra plata: ingreso o rendimiento.
 *   - Tarjeta, debes más: compra que no anoté · costo del banco (intereses, seguro, cuota de manejo).
 *   - Tarjeta, debes menos: devolución o cashback. Solo en pesos: en la deuda en divisa no se anotan
 *     devoluciones (§5.5, D14).
 *   - Crédito, debes más: intereses y seguros (costo del banco).
 *   - Crédito, debes menos: nada más (un abono olvidado se anota como abono).
 */
export function cuadreReasons({ kind, direction, foreign }: CuadreContext): CuadreReason[] {
  const explained: CuadreReason[] = [];
  if (kind === 'account') {
    if (direction === 'decrease') explained.push('unrecorded_expense', 'bank_cost');
    else explained.push('income');
  } else if (kind === 'card') {
    if (direction === 'increase') explained.push('unrecorded_expense', 'bank_cost');
    else if (!foreign) explained.push('card_refund');
  } else if (direction === 'increase' && !foreign) {
    explained.push('bank_cost');
  }
  return [...explained, 'unknown'];
}

/**
 * Arma el movimiento de un cuadre con su motivo. Devuelve null si no hay diferencia. Lanza si el motivo
 * no aplica a la entidad y la dirección (la hoja solo ofrece los de `cuadreReasons`), si falta la
 * categoría de un gasto no anotado o si se cuadra un crédito en divisa: son errores de quien llama.
 *
 * El monto es la diferencia en valor absoluto; el efecto lo decide el tipo del movimiento, que lleva el
 * valor registrado al real (§2: los saldos no se escriben a mano, se corrigen con un movimiento).
 */
export function buildCuadreMovement(input: BuildCuadreInput): TransactionDraft | null {
  const { entity, reason, foreign } = input;
  const direction = cuadreDirection(input.registered, input.real);
  if (direction === null) return null;

  if (entity.kind === 'loan' && foreign) {
    throw new Error('Un crédito se cuadra en pesos.');
  }
  if (!cuadreReasons({ kind: entity.kind, direction, foreign: !!foreign }).includes(reason)) {
    throw new Error(`El motivo ${reason} no aplica a este cuadre.`);
  }

  const diff = Math.abs(roundForeign(input.real - input.registered));
  const base = {
    ...movementShape(input, direction),
    date: input.date,
    concept: CONCEPTS[reason],
    tags: [],
    fixedMonthlyId: null,
    periodMonth: null,
    cuadre: reason,
  };
  if (!foreign) return { ...base, amount: diff, note: input.note ?? null };

  // En divisa: el monto vive en la moneda y su COP es la conversión del día, nunca menos de 1 peso (un
  // monto de 0 violaría §11), como el reconciliar en divisa de siempre.
  return {
    ...base,
    amount: Math.max(1, foreignToCop(diff, foreign.rateToCop)),
    note: input.note ?? buildForeignReconcileNote(foreign.currency, foreign.rateToCop),
    foreignCurrency: foreign.currency,
    foreignAmount: diff,
  };
}

/** Tipo, categoría y patas del movimiento de cada motivo (D5). */
function movementShape(
  input: BuildCuadreInput,
  direction: AdjustmentDirection,
): Pick<
  TransactionDraft,
  'type' | 'categoryId' | 'source' | 'destination' | 'adjustmentDirection'
> {
  const { entity, reason, categories } = input;
  switch (reason) {
    case 'unrecorded_expense':
      if (!input.expenseCategoryId) throw new Error('Falta la categoría del gasto no anotado.');
      return expenseFrom(entity, input.expenseCategoryId);
    case 'bank_cost':
      // En un crédito es un gasto con origen en el crédito (D5): sube lo que se debe.
      return expenseFrom(entity, categories.bankCosts);
    case 'income':
    case 'card_refund':
      // Un ingreso que llega a la cuenta, o a la tarjeta si es una devolución o un cashback (D4).
      return {
        type: 'income',
        categoryId: null,
        source: null,
        destination: entity,
        adjustmentDirection: null,
      };
    case 'unknown':
      return {
        type: 'adjustment',
        categoryId: categories.adjustment,
        source: entity,
        destination: null,
        adjustmentDirection: direction,
      };
  }
}

function expenseFrom(entity: EntityRef, categoryId: string): ReturnType<typeof movementShape> {
  return {
    type: 'expense',
    categoryId,
    source: entity,
    destination: null,
    adjustmentDirection: null,
  };
}

/** ¿El motivo de un cuadre corresponde al tipo y las patas del movimiento (D5)? */
export function cuadreMatchesMovement(
  reason: CuadreReason,
  txn: Pick<TransactionDraft, 'type' | 'destination'>,
): boolean {
  switch (reason) {
    case 'unrecorded_expense':
    case 'bank_cost':
      return txn.type === 'expense';
    case 'income':
      return txn.type === 'income' && txn.destination?.kind === 'account';
    case 'card_refund':
      return txn.type === 'income' && txn.destination?.kind === 'card';
    case 'unknown':
      return txn.type === 'adjustment';
  }
}

/**
 * Motivo que conserva un movimiento de cuadre al EDITARLO: el que tenía, si todavía corresponde al
 * movimiento editado; si no (p. ej. un ingreso que pasó a transferencia), ninguno. Así cambiar la nota
 * de un costo del banco no lo deja inválido, y lo editado no sigue contando como lo que ya no es.
 */
export function cuadreAfterEdit(
  previous: CuadreReason | null | undefined,
  edited: Pick<TransactionDraft, 'type' | 'destination'>,
): CuadreReason | null {
  return previous && cuadreMatchesMovement(previous, edited) ? previous : null;
}

/**
 * ¿Hay que recalcular antes de cuadrar esta entidad (D15)? Sí cuando la vista previa de Recalcular trae
 * un cambio para el MISMO valor que se cuadra: su caché no coincide con sus movimientos, y cuadrar contra
 * esa caché dejaría como diferencia un desfase que no es del banco.
 *
 * `currency` es la moneda en que se cuadra: null en pesos, 'USD' para una cuenta en dólares o la deuda en
 * dólares de una tarjeta. Un desfase en otro valor de la entidad no estorba: la referencia en pesos de
 * una cuenta en divisa (`cop_reference`) no entra en su cuadre en divisa, ni la deuda en dólares de una
 * tarjeta en el cuadre de su deuda en pesos.
 */
export function cuadreNeedsRecalculation(
  plan: RecalculationPlan,
  entity: EntityRef,
  currency: string | null,
): boolean {
  return plan.changes.some(
    (change) =>
      change.entity.kind === entity.kind &&
      change.entity.id === entity.id &&
      change.currency === currency &&
      change.measure !== 'cop_reference',
  );
}

/**
 * El valor que sigue la app y contra el que se cuadra (D15, la caché), en la moneda del cuadre: el saldo
 * de una cuenta (en su divisa si es en moneda extranjera), la deuda de una tarjeta (la de pesos o la de
 * una divisa) o el saldo de un crédito.
 */
export function cuadreRegisteredValue(subject: CuadreSubject, currency: string | null): number {
  switch (subject.kind) {
    case 'account':
      return currency ? (subject.entity.foreignAmount ?? 0) : subject.entity.cachedBalance;
    case 'card':
      return currency ? (subject.entity.foreignDebts?.[currency] ?? 0) : subject.entity.cachedDebt;
    case 'loan':
      return subject.entity.cachedBalance;
  }
}

/**
 * ¿Se puede cuadrar en esta moneda? Una cuenta se cuadra en SU moneda (§5.1: monomoneda); una tarjeta, en
 * pesos o en cualquier divisa; un crédito, solo en pesos. Devuelve el motivo del rechazo, o null.
 */
export function cuadreCurrencyError(
  subject: CuadreSubject,
  currency: string | null,
): string | null {
  if (subject.kind === 'account') {
    const own = subject.entity.foreignCurrency ?? null;
    return own === currency ? null : 'Una cuenta se cuadra en su propia moneda.';
  }
  if (subject.kind === 'loan' && currency) return 'Un crédito se cuadra en pesos.';
  return null;
}

/**
 * Días de calendario desde el último cuadre hasta hoy (0 = hoy), o null si nunca se ha cuadrado. Cuenta
 * días, no horas: lo cuadrado anoche a las 11 p. m. fue "ayer" esta mañana.
 */
export function daysSinceCuadre(cuadradaAt: Date | null, now: Date): number | null {
  if (!cuadradaAt) return null;
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return Math.max(0, Math.round((startOfDay(now) - startOfDay(cuadradaAt)) / 86_400_000));
}
