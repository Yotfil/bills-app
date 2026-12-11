// Helpers de fecha para la UI. El dominio guarda `Timestamp`; aquí se traduce a Date/strings
// para mostrar y para los inputs (CLAUDE.md §9.1: la conversión ocurre en la UI).
import { Timestamp } from 'firebase/firestore';

/** Timestamp de "ahora" (fecha por defecto al registrar, §5.4). */
export function nowTimestamp(): Timestamp {
  return Timestamp.fromDate(new Date());
}

/** 'YYYY-MM-DD' local, para `<input type="date">`. */
export function toDateInputValue(ts: Timestamp): string {
  const d = ts.toDate();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** Convierte el valor de un `<input type="date">` ('YYYY-MM-DD') a Timestamp (mediodía local). */
export function fromDateInputValue(value: string): Timestamp {
  const [year, month, day] = value.split('-').map(Number);
  // Mediodía para evitar saltos de día por zona horaria.
  return Timestamp.fromDate(new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 12, 0, 0));
}

/**
 * ¿El valor de un `<input type="date">` es una fecha completa? El campo se puede vaciar (el selector
 * tiene "Borrar"), y `fromDateInputValue('')` no falla: devuelve el año 1900. Quien guarde una fecha
 * escrita por el dueño revisa esto antes.
 */
export function isDateInputValue(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  // Un día que no existe (31 de febrero) se correría al mes siguiente.
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Clave de día local 'YYYY-MM-DD' para agrupar transacciones (§8.2). */
export function dayKey(ts: Timestamp): string {
  return toDateInputValue(ts);
}

/** Hora local 'HH:MM' (24h), p.ej. a qué hora se registró un movimiento (§8.2). '' si no hay dato. */
export function formatTime(ts: Timestamp | null): string {
  if (!ts) return '';
  return ts.toDate().toLocaleTimeString('es-CO', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/** Etiqueta amigable del día: "Hoy", "Ayer" o "D de mes". */
export function formatDayLabel(ts: Timestamp): string {
  const key = dayKey(ts);
  const today = dayKey(nowTimestamp());
  const yesterday = dayKey(Timestamp.fromDate(new Date(Date.now() - 86_400_000)));
  if (key === today) return 'Hoy';
  if (key === yesterday) return 'Ayer';
  return ts.toDate().toLocaleDateString('es-CO', { day: 'numeric', month: 'long' });
}

/** Clave de mes 'YYYY-MM' (para agrupar y filtrar por mes, §5.10, §8.1). */
export function monthKey(ts: Timestamp): string {
  return toDateInputValue(ts).slice(0, 7);
}

/** Mes actual como 'YYYY-MM' (periodo por defecto del dashboard, §8.1). */
export function currentMonthKey(): string {
  return monthKey(nowTimestamp());
}

/**
 * Mes contable 'YYYY-MM' de un movimiento PARA PRESUPUESTOS (§5.9): su `periodMonth` si lo tiene
 * (p.ej. un fijo pagado por adelantado pertenece a SU mes, no al de la fecha de pago), o el mes de su
 * fecha. La caja/Registro siempre usa la fecha real; solo los presupuestos usan este mes contable.
 */
export function transactionPeriodMonth(txn: { periodMonth: string | null; date: Timestamp }): string {
  return txn.periodMonth ?? monthKey(txn.date);
}

/** Fecha local de hoy como 'YYYY-MM-DD' (p.ej. para la caché diaria de la tasa, §5.11). */
export function todayIsoDate(): string {
  const d = new Date();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/**
 * Fecha local 'YYYY-MM-DD' de hace `days` días (0 = hoy, 1 = ayer, 2 = anteayer). La usa la captura
 * para anotar "Ayer" o "Anteayer" sin abrir un calendario (CLAUDE.md §16.1). Resta días de calendario,
 * no milisegundos, para no fallar en los cambios de horario.
 */
export function daysAgoDateInput(days: number, now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/**
 * Momento de un movimiento para saber cuál fue "la última vez" (memoria de conceptos, §16.1): el DÍA
 * del movimiento a la HORA en que se anotó. Los gastos anotados a mano guardan la fecha a mediodía, así
 * que dos del mismo día empatan; la hora de `createdAt` los desempata sin cambiar de día (un gasto de
 * ayer anotado hoy sigue siendo de ayer). Mientras la escritura está pendiente `createdAt` puede no
 * existir todavía: entonces se toma la hora de ahora (es lo último que se anotó).
 */
export function captureMoment(
  date: Timestamp,
  createdAt: Timestamp | null | undefined,
  nowMillis: number = Date.now(),
): number {
  const typedAt = createdAt ? createdAt.toMillis() : nowMillis;
  const msIntoDay = typedAt - dayStartMillis(millisToDateInput(typedAt));
  return dayStartMillis(toDateInputValue(date)) + msIntoDay;
}

/** Días del mes de `date` (28 a 31). El día 0 del mes siguiente es el último de este. */
export function daysInMonthOf(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

/** Desplaza una clave de mes 'YYYY-MM' por `delta` meses (puede ser negativo). */
export function addMonths(month: string, delta: number): string {
  const [year, m] = month.split('-').map(Number);
  const date = new Date(year ?? 1970, (m ?? 1) - 1 + delta, 1);
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${date.getFullYear()}-${mm}`;
}

/**
 * Milisegundos del inicio del día local ('YYYY-MM-DD' → 00:00:00.000). Cota inferior
 * inclusiva del filtro por rango de fechas del Registro (§8.2).
 */
export function dayStartMillis(dateInput: string): number {
  const [year, month, day] = dateInput.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 0, 0, 0, 0).getTime();
}

/**
 * Milisegundos del fin del día local ('YYYY-MM-DD' → 23:59:59.999). Cota superior
 * inclusiva del filtro por rango de fechas del Registro (§8.2).
 */
export function dayEndMillis(dateInput: string): number {
  const [year, month, day] = dateInput.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1, 23, 59, 59, 999).getTime();
}

/** Milisegundos → 'YYYY-MM-DD' local, para rehidratar un `<input type="date">`. */
export function millisToDateInput(ms: number): string {
  const d = new Date(ms);
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

/** Etiqueta de mes: "junio 2026" a partir de 'YYYY-MM'. */
export function formatMonthLabel(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(year ?? 1970, (m ?? 1) - 1, 1).toLocaleDateString('es-CO', {
    month: 'long',
    year: 'numeric',
  });
}

/** Solo el nombre del mes, en minúscula: "enero" a partir de 'YYYY-MM'. */
export function formatMonthName(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(year ?? 1970, (m ?? 1) - 1, 1).toLocaleDateString('es-CO', { month: 'long' });
}

/** Etiqueta de mes corta para ejes de gráficas: "jun" a partir de 'YYYY-MM'. */
export function formatMonthShort(month: string): string {
  const [year, m] = month.split('-').map(Number);
  return new Date(year ?? 1970, (m ?? 1) - 1, 1).toLocaleDateString('es-CO', { month: 'short' });
}

/**
 * Lista de las últimas `count` claves de mes ('YYYY-MM') en orden cronológico ascendente,
 * terminando en `endMonth` (por defecto el mes actual). Sirve para las tendencias mes a mes
 * de Reportes (§15). Ej.: recentMonthKeys(3, '2026-06') → ['2026-04','2026-05','2026-06'].
 */
export function recentMonthKeys(count: number, endMonth: string = currentMonthKey()): string[] {
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) months.push(addMonths(endMonth, -i));
  return months;
}
