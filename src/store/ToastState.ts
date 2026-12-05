import type { ToastMessage } from './ToastMessage';

// Aviso breve de la app (uno a la vez: el nuevo reemplaza al anterior). Estado de cliente puro.
export interface ToastState {
  toast: ToastMessage | null;
  show: (text: string, options?: { tone?: ToastMessage['tone']; undo?: () => void }) => void;
  dismiss: () => void;
}
