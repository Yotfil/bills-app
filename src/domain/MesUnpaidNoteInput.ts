import type { Account, FixedObligationMonthly } from './types';

// Lo que necesita la nota de la tarjeta "Fijos del mes" (Etapa 3, PR 3).
export interface MesUnpaidNoteInput {
  monthFixeds: FixedObligationMonthly[]; // los fijos del mes que se mira
  month: string; // el mes que se mira, 'YYYY-MM'
  currentMonth: string; // el mes de hoy: el disponible real solo descuenta ese
  accounts: Account[]; // todas, también las archivadas (como en `computeDisponible`)
}
