import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Reintentos de tareas de fondo que necesitan red: generar el mes y el auto-pago (Etapa 2, PR 3). Sin
 * señal fallan, y sin esto no se repetirían hasta reabrir la app.
 * - `retryKey` cambia cuando vale la pena reintentar: al volver la señal (evento 'online'), o cuando
 *   falla un intento durante el cual volvió la señal (el evento llegó mientras corría, cuando aún no
 *   había nada que reintentar, y ese reintento se habría perdido). Va en las dependencias del efecto.
 * - `startAttempt()` se llama al empezar un intento y devuelve la función a llamar si ese intento falla.
 */
export function useNetworkRetry(): { retryKey: number; startAttempt: () => () => void } {
  const [retryKey, setRetryKey] = useState(0);
  const reconnects = useRef(0);

  useEffect(() => {
    const onOnline = () => {
      reconnects.current += 1;
      setRetryKey((n) => n + 1);
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  const startAttempt = useCallback(() => {
    const reconnectsAtStart = reconnects.current;
    return () => {
      if (reconnects.current !== reconnectsAtStart) setRetryKey((n) => n + 1);
    };
  }, []);

  return { retryKey, startAttempt };
}
