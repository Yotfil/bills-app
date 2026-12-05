import { useEffect } from 'react';
import { useToastStore } from '../../store/toastStore';

// Cuánto dura un aviso en pantalla. Con "Deshacer" se deja un poco más para alcanzar a tocarlo.
const VISIBLE_MS = 4000;
const VISIBLE_WITH_UNDO_MS = 6000;

// Aviso breve arriba de la pantalla (arriba y no abajo: en el celular el teclado tapa la parte de
// abajo mientras se anota). Se monta una vez en AppLayout; cualquier pantalla lo dispara con
// `useToastStore.getState().show(...)`.
export function Toast() {
  const toast = useToastStore((s) => s.toast);
  const dismiss = useToastStore((s) => s.dismiss);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(dismiss, toast.undo ? VISIBLE_WITH_UNDO_MS : VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [toast, dismiss]);

  const undo = () => {
    toast?.undo?.();
    dismiss();
  };

  // La región "live" queda SIEMPRE montada (aunque vacía): los lectores de pantalla solo anuncian
  // de forma fiable los cambios dentro de una región que ya existía.
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex justify-center px-4 pt-[env(safe-area-inset-top)]"
    >
      {toast && (
        <div
          // `min-w-0` deja que la pastilla se encoja a lo ancho de la pantalla: sin él, un concepto
          // largo la estira y empuja "Deshacer" fuera de la vista. El aviso de error usa blanco FIJO
          // (no el token `white`, que los temas oscuros redefinen como oscuro) para leerse sobre rojo.
          className={`pointer-events-auto flex max-w-md min-w-0 items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium shadow-lg ${
            toast.tone === 'error' ? 'bg-red-600 text-[#ffffff]' : 'bg-slate-800 text-white'
          }`}
        >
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
  );
}
