import type { Category, Transaction } from '../../domain/types';

export interface TransactionRowProps {
  txn: Transaction;
  /** Categoría del movimiento (ícono); `undefined` si no tiene o ya no existe. */
  category: Category | undefined;
  /** Nombre del medio (origen o destino) ya resuelto. */
  methodName: string;
  /**
   * Muestra el día ("Hoy", "Ayer", "3 de diciembre") antes del tipo. Para listas que no agrupan por
   * día, como "Lo último que anotaste" en Anotar.
   */
  showDay?: boolean;
  /** Se invoca al tocar el movimiento (p. ej. para abrir su edición). */
  onSelect: (txn: Transaction) => void;
}
