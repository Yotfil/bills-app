import type { FixedObligationMonthly } from '../../../domain/types';

export interface MesFixedRowProps {
  fixed: FixedObligationMonthly;
  methodLabel: string; // nombre del medio de pago del mes
  showAutoPay?: boolean; // dice "se cobra solo" si el fijo tiene día de cobro (por defecto, sí)
  onOpen: () => void; // abre la hoja de acciones del fijo
}
