import type { RecalculationPreview } from '../../../data/recalculationService';

export interface RecalculatePreviewModalProps {
  preview: RecalculationPreview | null; // null = cerrado
  busy: boolean; // corrigiendo (o revisando de nuevo)
  error: string | null;
  notice: string | null; // p.ej. "tus saldos cambiaron mientras revisabas"
  onApply: () => void;
  onClose: () => void;
}
