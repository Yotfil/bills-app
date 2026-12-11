import type { Timestamp } from 'firebase/firestore';
import type { BaseDoc } from './BaseDoc';
import type { BudgetBoost } from './BudgetBoost';
import type { EntityRef } from './EntityRef';

export type TransactionType =
  | 'expense' // gasto real (cuenta -, o sube deuda de tarjeta)
  | 'income' // entra a una cuenta (o a una tarjeta: devolución o cashback, baja su deuda)
  | 'transfer' // entre cuentas propias
  | 'debt_payment' // abono a tarjeta/crédito
  | 'adjustment'; // reconciliación

export type AdjustmentDirection = 'increase' | 'decrease';

// Motivo de un cuadre (Cuadrar, D5; Etapa 2, PR 10): a qué se debió la diferencia contra el banco. Cada
// motivo crea un movimiento distinto (domain/cuadrar.ts):
//   'unrecorded_expense' → gasto real que no se anotó (con su categoría);
//   'bank_cost'          → gasto en "Costos del banco" (4x1000, comisiones, intereses, seguros);
//   'income'             → ingreso o rendimiento que llegó a una cuenta;
//   'card_refund'        → devolución o cashback que bajó la deuda de una tarjeta;
//   'unknown'            → "No sé": ajuste que queda "sin explicar" (domain/unexplained.ts).
export type CuadreReason =
  | 'unrecorded_expense'
  | 'bank_cost'
  | 'income'
  | 'card_refund'
  | 'unknown';

export interface Transaction extends BaseDoc {
  date: Timestamp;
  concept: string;
  type: TransactionType;
  amount: number; // entero COP, SIEMPRE positivo
  categoryId: string | null; // requerido en 'expense'; sistema/null en otros
  source: EntityRef | null; // origen: expense/transfer/debt_payment/adjustment
  // destino: income (account, o card si es devolución) / transfer (account) / debt_payment (card|loan)
  destination: EntityRef | null;
  adjustmentDirection: AdjustmentDirection | null; // solo en 'adjustment'
  tags: string[]; // p.ej. ['hormiga']
  note: string | null;
  fixedMonthlyId: string | null; // enlace al fijo que lo generó (si aplica)
  // El movimiento lo anotó el DUEÑO y después se enlazó a un fijo con "Ya lo anoté" (D2): no lo creó la
  // app al pagar. Sigue contando como anotado a mano para el aviso "Ayer no anotaste nada". Ausente o
  // false = sin enlace, o pago creado por la app.
  fixedLinkedByOwner?: boolean;
  // Mes contable 'YYYY-MM' al que pertenece el movimiento para PRESUPUESTOS (no para la caja). Si es
  // null, se usa el mes de `date`. Lo setea el pago de un fijo con el mes del fijo: así pagar HOY un
  // fijo de otro mes (p.ej. Julio por adelantado) consume el presupuesto de Julio, aunque el
  // movimiento —y el Registro/caja— sea de hoy. Separa "cuándo pagué" de "a qué mes pertenece".
  periodMonth: string | null;
  // Aumentos de presupuesto ligados a este ingreso (§5.9): parte del ingreso sube el tope de uno o
  // varios presupuestos en el mes elegido. Solo en `income`. Se hornea en el override del presupuesto
  // al crear y se revierte al borrar/editar. Ausente = sin aumentos.
  budgetBoosts?: BudgetBoost[];
  // Movimiento EN DIVISA sobre una cuenta en moneda extranjera (decisión 2026-07-09): el monto
  // original en la divisa; `amount` es su conversión a COP con la tasa del día (reportes/caja).
  // LIGADO y reversible: crear/editar/borrar aplica/revierte el delta sobre Account.foreignAmount
  // (la fuente de verdad); el lado y el signo los deriva foreignLedger.foreignDelta según el tipo
  // (ingreso, gasto, transferencia misma-moneda, ajuste). Ausente = movimiento COP normal.
  foreignCurrency?: string | null;
  foreignAmount?: number | null; // en la divisa, puede llevar decimales (la regla "entero" es COP)
  // Transferencia CROSS-MONEDA (cuentas en distinta moneda, montos manuales por lado): los campos
  // `amount`/`foreignCurrency`/`foreignAmount` de arriba describen la pata de ORIGEN (lo que sale);
  // estos describen la pata de DESTINO (lo que entra). Su presencia (`destinationAmount != null`)
  // marca la transferencia como cross-moneda. Cuando un lado es COP, `amount` y `destinationAmount`
  // coinciden (el valor real de la operación) y el ledger COP queda en neto cero; si ambos lados son
  // divisa, cada pata usa la conversión del día. Ausente = transferencia normal (misma moneda).
  destinationAmount?: number | null; // COP que ENTRA al destino (entero, positivo)
  destinationForeignCurrency?: string | null;
  destinationForeignAmount?: number | null; // en la divisa del destino (decimales permitidos)
  // Intereses y seguro dentro de un abono a CRÉDITO (D1, Etapa 2, PR 9): la parte de la cuota que se
  // va en costos del banco y NO baja el saldo. La cuenta baja `amount` completo; el crédito baja solo
  // el capital (`amount − financeCost`, domain/loanCost.loanPrincipal). Entero COP, 0 ≤ costo ≤ amount,
  // solo en `debt_payment` a un crédito. Ausente o null = todo el abono es capital (como antes).
  financeCost?: number | null;
  // El movimiento lo creó un cuadre (D5; Etapa 2, PR 10) y este es su motivo. Solo los 'unknown' suman a
  // lo "sin explicar" (D7). Ausente o null = no viene de un cuadre (o es un ajuste de antes del PR 10,
  // que no cuenta como sin explicar).
  cuadre?: CuadreReason | null;
}

/**
 * Datos de una transacción ANTES de persistir (sin los campos que pone la capa de datos:
 * id y timestamps de auditoría). La validación y el cálculo de saldos trabajan con esto.
 */
export type TransactionDraft = Omit<
  Transaction,
  'id' | 'createdAt' | 'updatedAt' | 'schemaVersion'
>;
