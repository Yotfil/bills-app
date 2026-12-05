// "Lo último que anotaste" en la pantalla Anotar (CLAUDE.md §16.1). Lógica PURA.
//
// Manda el momento en que se ANOTÓ, no la fecha del movimiento: al ponerse al día con lo de ayer,
// lo recién guardado sale arriba y se puede revisar o corregir al instante. Entran todos los tipos
// (ingresos, pagos de fijos, ajustes): son movimientos que el dueño quiere ver pasar.
import type { TransactionDraft } from './types';
import type { LatestEntriesOptions } from './LatestEntriesOptions';

export type { LatestEntriesOptions } from './LatestEntriesOptions';

export function latestEntries<T extends TransactionDraft>(
  transactions: T[],
  { limit, capturedAt }: LatestEntriesOptions<T>,
): T[] {
  // Lo pendiente de confirmar se trata como "infinitamente reciente".
  const moment = (txn: T) => capturedAt(txn) ?? Number.POSITIVE_INFINITY;
  // Sin restar: Infinity − Infinity daría NaN. `sort` es estable: si dos empatan (0), conservan el
  // orden en que llegaron.
  const newestFirst = (a: T, b: T) => {
    const [ma, mb] = [moment(a), moment(b)];
    if (ma === mb) return 0;
    return mb > ma ? 1 : -1;
  };
  return [...transactions].sort(newestFirst).slice(0, limit);
}
