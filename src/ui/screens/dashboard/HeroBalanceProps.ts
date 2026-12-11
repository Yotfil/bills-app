import type { DisponibleSummary } from '../../../domain/disponible';

export interface HeroBalanceProps {
  disponible: DisponibleSummary; // disponible real (número-héroe, §4) y de dónde sale
  total: number; // saldo total: TODO lo que hay, incluido lo de Ahorros
  // 'YYYY-MM' si el mes en curso aún no tiene sus fijos generados (D31); si no, null
  missingFixedsMonth: string | null;
}
