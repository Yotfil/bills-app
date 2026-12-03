import type { UsageDay } from './UsageDay';

// Archivo que descarga el dueño desde Ajustes para analizar cómo usa la app.
export interface UsageExport {
  schemaVersion: number;
  exportedAt: string; // ISO 8601
  appVersion: string;
  totalEvents: number;
  days: UsageDay[];
}
