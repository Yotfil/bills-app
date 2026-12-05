// Lo que el formulario de captura informa al guardar, para el registro de uso. Solo describe
// CÓMO se llenó el formulario; el monto va como rango y el concepto nunca se incluye.
export interface CaptureSavedInfo {
  type: string;
  amountBucket: string;
  /** Días entre la fecha del movimiento y hoy (0 = hoy, 1 = ayer…). */
  daysAgo: number;
  hormiga: boolean;
  hasConcept: boolean;
  hasNote: boolean;
  foreignCurrency: boolean;
  /** ¿Se guardó con el medio de pago que el formulario propuso al abrir? */
  keptDefaultSource: boolean;
  /** Anotar: si se llenó tocando un frecuente o una sugerencia ('none' = a mano). */
  pick?: 'frequent' | 'suggestion' | 'none';
  /** Anotar: la categoría la puso la memoria del concepto y el dueño no la cambió. */
  autoCategory?: boolean;
}
