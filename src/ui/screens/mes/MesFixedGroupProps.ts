import type { ReactNode } from 'react';
import type { EntityRef, FixedObligationMonthly } from '../../../domain/types';

export interface MesFixedGroupProps {
  title: string; // p.ej. "Los pagas tú"
  fixeds: FixedObligationMonthly[];
  total?: number; // suma del grupo, a la derecha del título
  headerAction?: ReactNode; // botón a la derecha del título (VER / OCULTAR de los pagados)
  collapsed?: boolean; // plegado: solo se ve el encabezado
  // false en "Los pagas tú": ahí un fijo con día de cobro es uno que ya NO se va a cobrar solo.
  showAutoPay?: boolean;
  methodLabel: (ref: EntityRef) => string;
  onOpen: (fixed: FixedObligationMonthly) => void;
  children?: ReactNode; // nota al pie del grupo
}
