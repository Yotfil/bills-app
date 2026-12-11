import type { Timestamp } from 'firebase/firestore';
import type { BaseDoc } from './BaseDoc';
import type { Archivable } from './Archivable';

export interface Loan extends BaseDoc, Archivable {
  name: string;
  originalAmount: number; // monto original del crédito (para el progreso de amortización)
  // Saldo al sembrar (semilla del onboarding, NO cambia tras crear). Los créditos creados antes de
  // guardarla no la traen (ausente): el primer recálculo la deduce del saldo actual y la guarda.
  seedBalance?: number;
  cachedBalance: number; // saldo actual (caché derivada de los abonos)
  monthlyPayment: number; // cuota mensual
  annualRate: number | null; // tasa opcional; sin ella, la fecha estimada es aproximada
  // Seguro que el banco cobra dentro de cada cuota (COP por mes). Con los intereses, es la parte de la
  // cuota que NO baja el saldo (D1, Etapa 2, PR 9; ver domain/loanCost). Ausente o 0 = sin seguro.
  monthlyInsurance?: number;
  startDate: Timestamp | null;
  // RECÁLCULO TOTAL (§9.3): cachedBalance = seedBalance + Σ(deltas de movimientos). `seedBalance`
  // es el saldo al momento de sembrar el crédito (puede venir ya parcialmente pagado), distinto
  // de `originalAmount` (que solo sirve para el % de progreso). Separar semilla y caché permite
  // reconstruir el saldo si las cachés divergen, igual que las cuentas con `initialBalance`.
  // Vínculo con la cuota: es IMPLÍCITO. Un fijo de tipo 'abono a deuda' cuyo `debtTargetId`
  // apunte a este crédito ES su cuota (§5.6). Ligados, comparten el valor y el estado de pago
  // del mes: pagar/deshacer en un lado se refleja en el otro. (No hay campo de vínculo aquí.)
  // Cuándo se cuadró por última vez contra el banco (Cuadrar, Etapa 2, PR 11): para "Cuadrada hace N
  // días". Lo escribe el cuadre, también uno sin diferencia (que no crea movimiento). Ausente o null =
  // nunca se ha cuadrado con la hoja nueva.
  cuadradaAt?: Timestamp | null;
  // DERIVADO: progress = 1 - (cachedBalance / originalAmount)
}
