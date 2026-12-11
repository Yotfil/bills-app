import type { Account, CreditCard, Loan } from './types';

// Lo que se cuadra, con su tipo (Cuadrar, Etapa 2, PR 11): una cuenta, una tarjeta o un crédito tal como
// se leyeron. Con el tipo, el dominio sabe qué valor sigue la app de cada uno.
export type CuadreSubject =
  | { kind: 'account'; entity: Account }
  | { kind: 'card'; entity: CreditCard }
  | { kind: 'loan'; entity: Loan };
