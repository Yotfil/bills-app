// Disponible real sin "Destinado" (Etapa 3, D16, D17 y D31). Lógica PURA.
//
//   disponible real = Σ saldos de las cuentas de uso en pesos − fijos del mes en curso sin pagar que salen
//                     de esas cuentas
//
// Por qué así:
// - Sin "Destinado", lo que falta por pagar del mes se descuenta solo: el dueño no tiene que apartarlo a
//   mano (D16). Solo el mes EN CURSO: un fijo olvidado de un mes pasado no castiga el número; Mes lo avisa.
// - Las bolsas de ahorro no son plata de uso (§5.1) y las cuentas en divisa tampoco: los fijos y Anotar
//   solo usan cuentas en pesos, y los dólares hay que pasarlos a pesos antes de gastarlos (D17).
// - Un fijo que se paga con tarjeta no baja ninguna cuenta (sube la deuda): no descuenta. Su abono sí,
//   porque sale de una cuenta.
// - Un fijo que sale de una bolsa de ahorro o de una cuenta en divisa no descuenta: esa plata no está en
//   la suma. Uno que sale de una cuenta archivada o que ya no existe SÍ descuenta: la plata igual tiene que
//   salir de alguna cuenta, y es mejor quedarse corto que inflar el número.
// - El número puede ser negativo (p.ej. el día 1, con todos los fijos sin pagar y el ingreso por llegar):
//   la pantalla lo muestra sin rojo con "Te faltan $X para cubrir los fijos del mes" (D31). Si no queda
//   ningún fijo por pagar, no "falta" nada para cubrirlos aunque una cuenta esté en negativo.
import { isPesoAccount } from './accountCurrency';
import { isUnpaidFixed } from './mesFixeds';
import type { Account, FixedObligationMonthly, FixedObligationTemplate } from './types';
import type { DisponibleInput } from './DisponibleInput';
import type { DisponibleSummary } from './DisponibleSummary';

export type { DisponibleInput } from './DisponibleInput';
export type { DisponibleSummary } from './DisponibleSummary';

/** ¿Esta cuenta suma al disponible? De uso (no bolsa de ahorro), en pesos y sin archivar. */
function countsInDisponible(account: Account): boolean {
  return !account.archived && !account.savingsBucket && isPesoAccount(account);
}

/**
 * Lo comprometido del mes: Σ monto presupuestado de los fijos de `month` sin pagar (pendientes o
 * destinados viejos, sin "no aplica") que salen de una cuenta cuya plata está en el disponible.
 */
export function committedFromAccounts(
  monthFixeds: FixedObligationMonthly[],
  month: string,
  accounts: Account[],
): number {
  // Cuentas cuya plata NO está en el disponible: un fijo que sale de ellas no descuenta.
  const outside = new Set(
    accounts.filter((a) => !a.archived && !countsInDisponible(a)).map((a) => a.id),
  );
  return monthFixeds
    .filter(
      (f) =>
        f.month === month &&
        isUnpaidFixed(f) &&
        f.paymentMethod.kind === 'account' &&
        !outside.has(f.paymentMethod.id),
    )
    .reduce((sum, f) => sum + f.budgetedAmount, 0);
}

/** El disponible real, con lo que hay en cuentas, lo comprometido y cuánto falta si es negativo. */
export function computeDisponible({
  accounts,
  monthFixeds,
  month,
}: DisponibleInput): DisponibleSummary {
  // En una cuenta en pesos el saldo es `cachedBalance` (no hay conversión: las de divisa no suman).
  const inAccounts = accounts
    .filter(countsInDisponible)
    .reduce((sum, a) => sum + a.cachedBalance, 0);
  const committed = committedFromAccounts(monthFixeds, month, accounts);
  const total = inAccounts - committed;
  return {
    inAccounts,
    committed,
    total,
    shortfall: total < 0 && committed > 0 ? -total : 0,
    fixedsGenerated: monthFixeds.some((f) => f.month === month),
  };
}

/**
 * ¿Falta generar los fijos del mes en curso? (D31) Sin ellos el disponible no descuenta nada y queda
 * inflado, así que la pantalla lo dice ("Aún no se generan los fijos de enero"). Solo si hay plantillas
 * activas: sin plantillas no hay nada que generar y el mes sin fijos es lo normal. Mismo criterio que el
 * rollover (`generateMonthlyFixeds`): activas y sin archivar.
 */
export function missingMonthFixeds(
  summary: Pick<DisponibleSummary, 'fixedsGenerated'>,
  templates: Pick<FixedObligationTemplate, 'active' | 'archived'>[],
): boolean {
  return !summary.fixedsGenerated && templates.some((t) => t.active && !t.archived);
}
