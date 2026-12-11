import type { AdjustmentDirection, LedgerEntityKind } from './types';

// Qué se está cuadrando (D5): la entidad, hacia dónde va la diferencia y si se cuadra en una divisa (una
// cuenta en moneda extranjera o la deuda en divisa de una tarjeta). De esto dependen los motivos.
export interface CuadreContext {
  kind: LedgerEntityKind;
  // Del valor que sigue la app: el saldo (cuenta, crédito) o la deuda (tarjeta). 'increase' = el real es
  // mayor que el registrado: a una cuenta le sobra plata; en una tarjeta o un crédito se debe más.
  direction: AdjustmentDirection;
  foreign: boolean;
}
