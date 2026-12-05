import { useEffect, useState } from 'react';
import { todayIsoDate } from '../../lib/date';

/** Milisegundos hasta la próxima medianoche local (más un segundo de margen). */
function msUntilNextMidnight(now: Date = new Date()): number {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return midnight.getTime() - now.getTime() + 1000;
}

/**
 * Hoy como 'YYYY-MM-DD'. La PWA puede quedar abierta en Anotar de un día para otro, y "ayer" o "los
 * días que faltan" no deben quedarse con el día en que se abrió: se recalcula al volver a la app y a
 * la medianoche si sigue a la vista.
 */
export function useTodayKey(): string {
  const [today, setToday] = useState(todayIsoDate);
  useEffect(() => {
    // Si el día no cambió, React no vuelve a pintar (mismo valor).
    const refresh = () => setToday(todayIsoDate());
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    // Al cambiar `today` el efecto se vuelve a armar con la siguiente medianoche.
    const midnight = setTimeout(refresh, msUntilNextMidnight());
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      clearTimeout(midnight);
    };
  }, [today]);
  return today;
}
