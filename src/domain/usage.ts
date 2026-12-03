// Registro de uso (analítica propia y descargable). Funciones puras: agrupan, limpian y exportan
// eventos de COMPORTAMIENTO (qué pantallas y botones se usan, cuánto tarda anotar un gasto…).
//
// Regla de privacidad: el registro sirve para mejorar la app, no para duplicar las finanzas del
// dueño. Por eso NUNCA guarda conceptos ni montos exactos; un monto solo entra como rango.
import type { UsageDay } from './UsageDay';
import type { UsageEvent, UsageProps } from './UsageEvent';
import type { UsageExport } from './UsageExport';

export type { UsageDay } from './UsageDay';
export type { UsageEvent, UsageProps } from './UsageEvent';
export type { UsageExport } from './UsageExport';

export const USAGE_SCHEMA_VERSION = 1;

/** Tope de eventos por día y dispositivo: protege el límite de 1 MB por documento de Firestore. */
export const MAX_EVENTS_PER_DAY = 3000;

const MAX_TEXT_LENGTH = 120;

// Límites superiores (exclusivos) de cada rango de monto, en COP.
const AMOUNT_BUCKETS: Array<[limit: number, label: string]> = [
  [5_000, '<5k'],
  [15_000, '5k-15k'],
  [50_000, '15k-50k'],
  [200_000, '50k-200k'],
  [1_000_000, '200k-1M'],
];

/** Rango al que pertenece un monto en COP. Es lo único que el registro guarda de un valor. */
export function amountBucket(amount: number): string {
  const value = Math.abs(amount);
  if (value === 0) return '0';
  for (const [limit, label] of AMOUNT_BUCKETS) {
    if (value < limit) return label;
  }
  return '>1M';
}

/** Día local 'YYYY-MM-DD' de un instante (ms epoch). Agrupa los eventos en documentos diarios. */
export function usageDayKey(at: number): string {
  const d = new Date(at);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/**
 * Ruta de pantalla sin datos identificables: reemplaza por ':id' los segmentos que parecen un id
 * de documento (largos, o con dígitos) y descarta query y hash.
 * '/mas/cuentas/aB3xK9pQ2LmN7/movimientos' → '/mas/cuentas/:id/movimientos'.
 */
export function scrubPath(path: string): string {
  const clean = path.split(/[?#]/)[0] ?? '';
  const segments = clean.split('/').map((segment) => {
    const looksLikeId = segment.length >= 16 || /\d/.test(segment);
    return looksLikeId ? ':id' : segment;
  });
  return segments.join('/') || '/';
}

/** Recorta textos largos y descarta `undefined`, para que Firestore acepte las propiedades. */
export function cleanProps(props: Record<string, unknown> | undefined): UsageProps | undefined {
  if (!props) return undefined;
  const result: UsageProps = {};
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    if (typeof value === 'string') result[key] = value.slice(0, MAX_TEXT_LENGTH);
    else if (typeof value === 'number') result[key] = Number.isFinite(value) ? value : null;
    else if (typeof value === 'boolean' || value === null) result[key] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/** Agrupa eventos por su día local, conservando el orden de llegada dentro de cada día. */
export function groupEventsByDay(events: UsageEvent[]): Record<string, UsageEvent[]> {
  const byDay: Record<string, UsageEvent[]> = {};
  for (const event of events) {
    const day = usageDayKey(event.at);
    (byDay[day] ??= []).push(event);
  }
  return byDay;
}

/** Arma el archivo descargable: días en orden cronológico y eventos ordenados por hora. */
export function buildUsageExport(
  days: UsageDay[],
  appVersion: string,
  exportedAt: Date,
): UsageExport {
  const sortedDays = days
    .map((day) => ({ ...day, events: [...day.events].sort((a, b) => a.at - b.at) }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.deviceId.localeCompare(b.deviceId));
  return {
    schemaVersion: USAGE_SCHEMA_VERSION,
    exportedAt: exportedAt.toISOString(),
    appVersion,
    totalEvents: sortedDays.reduce((sum, day) => sum + day.events.length, 0),
    days: sortedDays,
  };
}
