import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useSessionStore } from '../../store/sessionStore';
import { useUsagePrefsStore } from '../../store/usagePrefsStore';
import { configureUsage, flushUsage, setUsageScreen, track } from '../../data/usageTracker';
import { scrubPath } from '../../domain/usage';
import { tapId } from '../../lib/usageTap';

function errorKind(error: unknown): string {
  if (typeof error !== 'object' || error === null) return 'unknown';
  const { code, name } = error as { code?: unknown; name?: unknown };
  if (typeof code === 'string') return code;
  return typeof name === 'string' ? name : 'unknown';
}

// Observador global del registro de uso. Se monta una vez en el layout y captura, sin tocar las
// pantallas: inicio de sesión de uso, cambios de pantalla (con el tiempo en la anterior), toques
// en botones y enlaces, salidas de la app y errores no controlados. No renderiza nada.
export function UsageWatcher() {
  const uid = useSessionStore((s) => s.user?.uid ?? null);
  const enabled = useUsagePrefsStore((s) => s.enabled);
  const deviceId = useUsagePrefsStore((s) => s.deviceId);
  const { pathname } = useLocation();
  const previous = useRef<{ screen: string; since: number } | null>(null);

  // Sesión del rastreador + evento de arranque (una vez por carga de la app).
  useEffect(() => {
    configureUsage({ uid, enabled, deviceId });
    // Al cerrar sesión (el layout se desmonta) el rastreador deja de atribuir eventos a este usuario.
    return () => configureUsage({ uid: null, enabled, deviceId });
  }, [uid, enabled, deviceId]);

  useEffect(() => {
    // La pantalla se fija antes: si no, el arranque quedaría atribuido a Inicio aunque se abra otra.
    setUsageScreen(scrubPath(window.location.pathname));
    track('session_start', {
      installed: window.matchMedia('(display-mode: standalone)').matches,
      width: window.innerWidth,
      online: navigator.onLine,
    });
  }, []);

  // Cambio de pantalla: registra de dónde se viene y cuánto se estuvo ahí.
  useEffect(() => {
    const screen = scrubPath(pathname);
    const now = Date.now();
    const from = previous.current;
    setUsageScreen(screen);
    track('screen_view', from ? { from: from.screen, msOnPrevious: now - from.since } : {});
    previous.current = { screen, since: now };
  }, [pathname]);

  useEffect(() => {
    // Fase de captura: ve el toque aunque el componente detenga la propagación.
    const onClick = (event: MouseEvent) => {
      const id = tapId(event.target instanceof Element ? event.target : null);
      if (id) track('tap', { id });
    };
    // Al ocultarse la app (cambio de app, bloqueo, cierre) se sube lo pendiente; al volver se
    // registra cuánto estuvo fuera, para no confundir esa pausa con tiempo de uso.
    let hiddenAt: number | null = null;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        track('app_hidden');
        flushUsage();
      } else if (hiddenAt !== null) {
        track('app_visible', { msAway: Date.now() - hiddenAt });
        hiddenAt = null;
      }
    };
    // De un error solo se guarda su tipo o código (p.ej. 'TypeError', 'permission-denied'), nunca
    // el mensaje: puede traer datos del usuario.
    const onError = (event: ErrorEvent) => track('app_error', { kind: errorKind(event.error) });
    const onRejection = (event: PromiseRejectionEvent) =>
      track('app_error', { kind: errorKind(event.reason) });

    document.addEventListener('click', onClick, true);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushUsage);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushUsage);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, []);

  return null;
}
