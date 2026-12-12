import type { DisponibleSummary } from '../../domain/disponible';

// Lo que necesita una pantalla para mostrar el disponible real de hoy (Etapa 3, D16, D17 y D31).
export interface DisponibleRealState {
  summary: DisponibleSummary; // el número y de dónde sale: en cuentas − fijos del mes sin pagar
  // 'YYYY-MM' del mes en curso si aún no tiene sus fijos generados y hay plantillas activas; si no, null
  missingFixedsMonth: string | null;
  // true mientras cargan las cuentas, los fijos del mes o las plantillas: el número aún no es el real
  loading: boolean;
}
