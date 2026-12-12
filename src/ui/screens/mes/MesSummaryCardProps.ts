import type { MesTotals } from '../../../domain/mesFixeds';
import type { MesUnpaidNote } from '../../../domain/mesNote';

export interface MesSummaryCardProps {
  totals: MesTotals;
  note: MesUnpaidNote | null; // qué parte de lo que falta ya está descontada del disponible
}
