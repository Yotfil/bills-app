import { useRef, useState } from 'react';
import { describeError } from '../../lib/firebaseError';

/**
 * Unifica el patrón busy/error de las acciones asíncronas de la UI (guardar, pagar, borrar…):
 * `run` ejecuta la acción, marca `busy` mientras corre (para deshabilitar el submit) y, si falla,
 * traduce el error a un mensaje mostrable en `error` — nunca se traga el fallo en silencio.
 * Devuelve `true` si la acción terminó bien (el caller decide si cierra el modal / limpia el form).
 * `setError` queda expuesto para errores de validación propios del form (mismo canal de mensaje).
 *
 * Doble toque: mientras una acción corre, otro `run` no ejecuta nada y devuelve `null` (ni éxito ni
 * fallo: el toque se ignoró). La guarda es un `ref` (síncrono) y no `busy`: el estado no cambia
 * hasta el próximo render, así que dos toques seguidos veían `busy = false` y ejecutaban dos veces
 * (p.ej. dos pagos del mismo fijo).
 */
export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  async function run(action: () => Promise<unknown>): Promise<boolean | null> {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      setError(describeError(err));
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}
