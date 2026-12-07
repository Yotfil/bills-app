import type { FixedStatus } from './types';

// Un fijo del mes, tal como lo muestra el diagnóstico de Recalcular (Etapa 2, PR 6).
export interface AuditFixed {
  id: string;
  name: string;
  month: string; // 'YYYY-MM'
  status: FixedStatus;
}
