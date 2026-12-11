import type { Timestamp } from 'firebase/firestore';
import type { BaseDoc } from './BaseDoc';
import type { Archivable } from './Archivable';

export type AccountType = 'savings' | 'cash' | 'term_deposit';

export interface Account extends BaseDoc, Archivable {
  name: string;
  type: AccountType;
  initialBalance: number; // semilla del onboarding
  cachedBalance: number; // derivado de los movimientos (caché)
  // Si es una "bolsa de ahorro" (dinero apartado): se muestra en la sección Ahorros y NO
  // cuenta en el disponible real (§4). False = cuenta de uso/gasto normal.
  savingsBucket: boolean;
  // Cuenta en MONEDA EXTRANJERA (decisión 2026-07-09): la cuenta es monomoneda y su fuente de
  // verdad es `foreignAmount` (en su divisa; admite decimales), movida SOLO por movimientos en
  // esa divisa (ver foreignLedger.foreignDelta). El COP que se muestra es la conversión EN VIVO
  // con la tasa del día (foreignBalance.accountBalanceCop); `cachedBalance` queda como ledger
  // COP interno y fallback offline. null = cuenta en COP normal.
  foreignCurrency: string | null;
  foreignAmount: number | null;
  // Semilla EN DIVISA (Etapa 2, PR 6): el monto en divisa con que se creó la cuenta, que NO cambia
  // después. Recalcular reconstruye `foreignAmount` = semilla + Σ movimientos en divisa, igual que
  // `cachedBalance` desde `initialBalance`. Las cuentas creadas antes no la traen (ausente): el primer
  // recálculo la deduce del monto actual y la guarda. null = cuenta en pesos.
  initialForeignAmount?: number | null;
  // Cuándo se cuadró por última vez contra el banco (Cuadrar, Etapa 2, PR 11): para "Cuadrada hace N
  // días". Lo escribe el cuadre, también uno sin diferencia (que no crea movimiento). Ausente o null =
  // nunca se ha cuadrado con la hoja nueva.
  cuadradaAt?: Timestamp | null;
  color: string;
  icon: string;
  sortOrder: number;
  // Sin "Destinado" (Etapa 3) una cuenta ya no tiene reservado ni disponible propios: lo que falta por
  // pagar del mes se descuenta del disponible real de todas las cuentas de uso (`disponible.ts`).
}
