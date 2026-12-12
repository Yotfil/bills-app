import type { FixedObligationMonthly } from '../../../domain/types';

export interface MesFixedRowProps {
  fixed: FixedObligationMonthly;
  methodLabel: string; // nombre del medio de pago del mes
  onOpen: () => void; // abre la hoja de acciones del fijo
}
