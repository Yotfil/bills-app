import { useRef, useState } from 'react';
import { describeError } from '../../lib/firebaseError';

/**
 * Como `useAsyncAction`, pero con la guarda y el error POR ÍTEM (`key`), para listas donde cada fila
 * tiene su propia acción (p.ej. "Pagar cuota" de cada tarjeta o crédito):
 * - Un segundo `run` del mismo ítem mientras corre no ejecuta nada y devuelve `null`. La guarda es un
 *   `ref` (síncrono): el estado no cambia hasta el próximo render.
 * - Otro ítem sí puede actuar mientras tanto. Sin conexión un pago queda en curso hasta que vuelve la
 *   red; no debe bloquear las demás filas de la pantalla.
 * - El error queda en el ítem que falló (`errorFor`) y se limpia al reintentar ese ítem.
 */
export function useKeyedAsyncAction() {
  const running = useRef(new Set<string>());
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set());
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});

  function setBusy(key: string, busy: boolean) {
    setBusyKeys((prev) => {
      const next = new Set(prev);
      if (busy) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  function setError(key: string, message: string | null) {
    setErrors((prev) => {
      const next = { ...prev };
      if (message === null) delete next[key];
      else next[key] = message;
      return next;
    });
  }

  async function run(key: string, action: () => Promise<unknown>): Promise<boolean | null> {
    if (running.current.has(key)) return null;
    running.current.add(key);
    setBusy(key, true);
    setError(key, null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(key, describeError(err));
      return false;
    } finally {
      running.current.delete(key);
      setBusy(key, false);
    }
  }

  const isBusy = (key: string): boolean => busyKeys.has(key);
  const errorFor = (key: string): string | null => errors[key] ?? null;

  return { run, isBusy, errorFor };
}
