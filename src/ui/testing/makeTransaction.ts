// Movimiento ya guardado (con id y fechas reales) para los tests de componentes. Parte del borrador
// de los tests de dominio y agrega lo que pone la capa de datos.
import { Timestamp } from 'firebase/firestore';
import { makeTxn } from '../../domain/__tests__/fixtures';
import type { Transaction } from '../../domain/types';

export function makeTransaction(
  partial: Partial<Transaction> & { id: string },
  now: Date = new Date(),
): Transaction {
  const stamp = Timestamp.fromDate(now);
  return {
    ...makeTxn({ date: stamp }),
    createdAt: stamp,
    updatedAt: stamp,
    schemaVersion: 1,
    ...partial,
  };
}
