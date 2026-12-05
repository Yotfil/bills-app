import type { ToastMessage } from './ToastMessage';

// Avisos breves de la app. Estado de cliente puro. Hay dos espacios independientes:
//  - `toast`: el aviso informativo (uno a la vez: el nuevo reemplaza al anterior).
//  - `error`: el último error. Va aparte para que un "Guardado · …" posterior NO lo tape: un error
//    de guardado significa que algo que se mostró como anotado no quedó, y el dueño debe enterarse.
export interface ToastState {
  toast: ToastMessage | null;
  error: ToastMessage | null;
  show: (text: string, options?: { tone?: ToastMessage['tone']; undo?: () => void }) => void;
  dismiss: () => void;
  dismissError: () => void;
}
