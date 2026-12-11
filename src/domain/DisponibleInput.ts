import type { Account, FixedObligationMonthly } from './types';

// Datos para calcular el disponible real sin "Destinado" (Etapa 3, D16 y D17).
export interface DisponibleInput {
  accounts: Account[]; // todas: la función deja solo las de uso, en pesos y sin archivar
  monthFixeds: FixedObligationMonthly[]; // los fijos del mes en curso (otros meses se ignoran)
  month: string; // 'YYYY-MM': el mes en curso
}
