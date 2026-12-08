import type { AuditFixed } from './AuditFixed';

// La misma plantilla generada dos o más veces en un mes (fijos del mes repetidos).
export interface RepeatedFixed {
  month: string;
  templateId: string;
  fixeds: AuditFixed[];
}
