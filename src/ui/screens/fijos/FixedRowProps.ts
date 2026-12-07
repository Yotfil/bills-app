import type { FixedObligationMonthly } from '../../../domain/types';

export interface FixedRowProps {
  fixed: FixedObligationMonthly;
  onAllocate: () => void; // pendiente → destinado
  onUnallocate: () => void; // destinado → pendiente (deshacer)
  onPay: () => void; // abrir el flujo de pago (crea movimiento)
  onLink: () => void; // "Ya lo anoté": enlazar con un movimiento ya anotado (D2)
  onNotApplicable: () => void; // "Este mes no aplica" (D12): sale de pendientes sin tocar saldos
  onApplicable: () => void; // deshacer "Este mes no aplica"
  onRevert: () => void; // deshacer el pago (devuelve el dinero si hubo movimiento)
  // Selección para acciones masivas (opcional). Si se pasa onToggleSelect, se muestra el checkbox.
  selected?: boolean;
  onToggleSelect?: () => void;
  // "Apagar" (§8.3): excluye este gasto del cálculo temporal de "Por destinar". Si se pasa
  // onToggleMute, se muestra el icono de ojo; `muted` atenúa la fila.
  muted?: boolean;
  onToggleMute?: () => void;
  // Ítem del checklist de una bolsa (§5.9 ext.): se renderiza indentado bajo su presupuesto.
  nested?: boolean;
}
