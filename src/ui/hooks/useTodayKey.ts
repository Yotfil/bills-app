import { useEffect, useState } from 'react';
import { todayIsoDate } from '../../lib/date';

/**
 * Hoy como 'YYYY-MM-DD'. Se recalcula cada vez que la app vuelve a primer plano: la PWA puede quedar
 * abierta de un día para otro en la pantalla Anotar, y "ayer" o "los días que faltan" no deben
 * quedarse con el día en que se abrió.
 */
export function useTodayKey(): string {
  const [today, setToday] = useState(todayIsoDate);
  useEffect(() => {
    // Si el día no cambió, React no vuelve a pintar (mismo valor).
    const refresh = () => setToday(todayIsoDate());
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return today;
}
