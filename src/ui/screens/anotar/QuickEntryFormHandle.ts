// Lo que la pantalla Anotar le puede pedir al formulario desde fuera.
export interface QuickEntryFormHandle {
  /** Ponerse al día (aviso "Ayer no anotaste nada"): fecha en "Ayer" y el cursor en el monto. */
  startCatchUp: () => void;
}
