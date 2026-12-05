import { useEffect } from 'react';
import { useToastStore } from '../../store/toastStore';

// Cuánto dura un aviso en pantalla. Con "Deshacer" se deja un poco más para alcanzar a tocarlo.
// Los errores NO se ocultan solos: se quedan hasta que el dueño los cierra.
const VISIBLE_MS = 4000;
const VISIBLE_WITH_UNDO_MS = 6000;

// Avisos breves arriba de la pantalla (arriba y no abajo: en el celular el teclado tapa la parte de
// abajo mientras se anota). Se monta una vez en AppLayout; cualquier pantalla los dispara con
// `useToastStore.getState().show(...)`. El error y el aviso informativo se apilan: guardar otro
// movimiento no tapa un error anterior.
export function Toast() {
  const toast = useToastStore((s) => s.toast);
  const error = useToastStore((s) => s.error);
  const dismiss = useToastStore((s) => s.dismiss);
  const dismissError = useToastStore((s) => s.dismissError);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismiss, toast.undo ? VISIBLE_WITH_UNDO_MS : VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);

  // Al salir de la app (cerrar sesión) no debe quedar un aviso guardado: su "Deshacer" apunta a la
  // sesión anterior y reaparecería al volver a entrar.
  useEffect(
    () => () => {
      dismiss();
      dismissError();
    },
    [dismiss, dismissError],
  );

  const undo = () => {
    toast?.undo?.();
    dismiss();
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4 pt-[env(safe-area-inset-top)]">
      {/* Las regiones "live" quedan SIEMPRE montadas (aunque vacías): los lectores de pantalla solo
          anuncian de forma fiable los cambios dentro de una región que ya existía. */}
      <div role="alert" className="flex max-w-full justify-center">
        {error && (
          // Sin recortar el texto: el motivo del error tiene que poder leerse completo. Blanco FIJO
          // (no el token `white`, que los temas oscuros redefinen como oscuro) para leerse sobre rojo.
          <div className="pointer-events-auto flex max-w-md min-w-0 items-start gap-3 rounded-2xl bg-red-600 px-4 py-2.5 text-sm font-medium text-[#ffffff] shadow-lg">
            <span className="min-w-0 break-words">{error.text}</span>
            <button
              type="button"
              data-track="toast_error_cerrar"
              onClick={dismissError}
              className="shrink-0 font-semibold underline"
            >
              Cerrar
            </button>
          </div>
        )}
      </div>
      <div role="status" aria-live="polite" className="flex max-w-full justify-center">
        {toast && (
          // `min-w-0` deja que la pastilla se encoja a lo ancho de la pantalla: sin él, un concepto
          // largo la estira y empuja "Deshacer" fuera de la vista.
          <div className="pointer-events-auto flex max-w-md min-w-0 items-center gap-3 rounded-full bg-slate-800 px-4 py-2.5 text-sm font-medium text-white shadow-lg">
            <span className="min-w-0 truncate">{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                data-track="toast_deshacer"
                onClick={undo}
                className="shrink-0 font-semibold underline"
              >
                Deshacer
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
