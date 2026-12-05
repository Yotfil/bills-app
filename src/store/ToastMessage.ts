// Aviso breve que aparece encima de la pantalla (p.ej. "Guardado · Café $9.500" con "Deshacer").
export interface ToastMessage {
  id: number; // distinto en cada aviso: reinicia el temporizador aunque el texto se repita
  text: string;
  tone: 'info' | 'error';
  undo: (() => void) | null; // si existe, el aviso muestra "Deshacer"
}
