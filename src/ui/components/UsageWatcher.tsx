import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useSessionStore } from '../../store/sessionStore';
import { useUsagePrefsStore } from '../../store/usagePrefsStore';
import { configureUsage, flushUsage, setUsageScreen, track } from '../../data/usageTracker';
import { scrubPath } from '../../domain/usage';
import { tapId } from '../../lib/usageTap';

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
  }, [uid, enabled, deviceId]);

  useEffect(() => {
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
    // Al ocultarse la app (cambio de app, bloqueo, cierre) se sube lo pendiente.
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') return;
      track('app_hidden');
      flushUsage();
    };
    const onError = (event: ErrorEvent) => track('app_error', { message: event.message });
    const onRejection = (event: PromiseRejectionEvent) =>
      track('app_error', { message: String(event.reason?.message ?? event.reason) });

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
