import type { SpendingLeft } from '../../../domain/spendingPlan';

export interface SpendingLeftCardProps {
  spending: SpendingLeft; // "te queda para gastar este mes" ya calculado (dominio)
}
