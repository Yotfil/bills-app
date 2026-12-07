import { useEffect, useState } from 'react';

/**
 * Cuántas veces volvió la conexión desde que se montó el componente. Sirve de dependencia de un efecto
 * para reintentar lo que necesita red (generar el mes, el auto-pago) cuando vuelve la señal (Etapa 2,
 * PR 3): sin red, esas tareas fallan y sin esto no se repetirían hasta reabrir la app.
 */
export function useReconnectCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const onOnline = () => setCount((n) => n + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);
  return count;
}
