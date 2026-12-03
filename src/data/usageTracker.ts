// Rastreador de uso: recibe eventos desde la UI (`track`), los acumula en una cola local y los
// sube a Firestore agrupados por día. Está aislado a propósito: si se borra este módulo y sus
// llamadas, el resto de la app no cambia.
//
// Nunca debe estorbar: `track` no lanza, no espera red y no bloquea el guardado de un gasto.
import { appendUsageEvents } from './usageRepository';
import type { UsageTrackerConfig } from './UsageTrackerConfig';
import { APP_VERSION } from '../lib/appVersion';
import { cleanProps, groupEventsByDay, MAX_EVENTS_PER_DAY, type UsageEvent } from '../domain/usage';

export type { UsageTrackerConfig } from './UsageTrackerConfig';

const STORAGE_KEY = 'usage-queue';
const FLUSH_AFTER_EVENTS = 20;
const FLUSH_AFTER_MS = 30_000;
// Tope de la cola local: si no se puede subir (sin sesión, reglas sin desplegar), se descartan
// los eventos más viejos en vez de crecer sin límite en localStorage.
const MAX_QUEUE = 500;

let config: UsageTrackerConfig = { uid: null, enabled: false, deviceId: '' };
let screen = '/';
let queue: UsageEvent[] = loadQueue();
let timer: ReturnType<typeof setTimeout> | null = null;
let lastAt = 0;
// Eventos ya enviados hoy desde este dispositivo, para respetar MAX_EVENTS_PER_DAY.
let sentToday = { day: '', count: 0 };
let warned = false;

function loadQueue(): UsageEvent[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UsageEvent[]) : [];
  } catch {
    return [];
  }
}

function saveQueue(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // localStorage lleno o no disponible: la cola sigue en memoria.
  }
}

/** Actualiza la sesión del rastreador. Al desactivar, descarta lo que estuviera en cola. */
export function configureUsage(next: UsageTrackerConfig): void {
  config = next;
  if (!next.enabled) {
    queue = [];
    saveQueue();
    return;
  }
  if (next.uid && queue.length > 0) flushUsage();
}

/** Pantalla actual (ruta ya limpia de ids): se adjunta a cada evento. */
export function setUsageScreen(next: string): void {
  screen = next;
}

/** Registra un evento de uso. Nunca lanza ni espera: es seguro llamarlo desde cualquier handler. */
export function track(name: string, props?: Record<string, unknown>): void {
  if (!config.enabled) return;
  try {
    // `arrayUnion` descarta elementos idénticos: garantizamos que `at` sea único y creciente.
    const at = Math.max(Date.now(), lastAt + 1);
    lastAt = at;
    const cleaned = cleanProps(props);
    queue.push(cleaned ? { at, name, screen, props: cleaned } : { at, name, screen });
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    saveQueue();

    if (queue.length >= FLUSH_AFTER_EVENTS) flushUsage();
    else timer ??= setTimeout(flushUsage, FLUSH_AFTER_MS);
  } catch {
    // El registro de uso jamás debe romper la acción del usuario.
  }
}

/** Sube la cola a Firestore. Sin sesión, la cola espera. */
export function flushUsage(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  const uid = config.uid;
  if (!config.enabled || !uid || queue.length === 0) return;

  const batch = queue;
  queue = [];
  saveQueue();

  for (const [day, events] of Object.entries(groupEventsByDay(batch))) {
    const allowed = takeDailyAllowance(day, events);
    if (allowed.length === 0) continue;
    // No se espera: sin conexión Firestore encola la escritura y la sube al reconectar.
    appendUsageEvents(
      uid,
      { day, deviceId: config.deviceId, appVersion: APP_VERSION },
      allowed,
    ).catch((err: unknown) => {
      if (warned) return;
      warned = true;
      console.warn('Registro de uso: no se pudo guardar.', err);
    });
  }
}

function takeDailyAllowance(day: string, events: UsageEvent[]): UsageEvent[] {
  if (sentToday.day !== day) sentToday = { day, count: 0 };
  const room = Math.max(0, MAX_EVENTS_PER_DAY - sentToday.count);
  const allowed = events.slice(0, room);
  sentToday.count += allowed.length;
  return allowed;
}

/** Solo para tests: reinicia el estado del módulo. */
export function resetUsageTrackerForTests(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  queue = [];
  config = { uid: null, enabled: false, deviceId: '' };
  screen = '/';
  lastAt = 0;
  sentToday = { day: '', count: 0 };
  warned = false;
  saveQueue();
}
