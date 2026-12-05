import type { Timestamp } from 'firebase/firestore';

// Lo que falta, aparte del formulario, para armar el movimiento de Anotar.
export interface QuickEntryBuildContext {
  date: Timestamp; // fecha elegida (hoy, ayer o anteayer)
  categoryName?: string; // concepto por defecto de un gasto sin concepto escrito
  antojo: boolean; // lo que muestra el botón de antojo (sugerido o elegido)
}
