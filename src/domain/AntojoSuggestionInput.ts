// Datos para sugerir "antojo" en la captura (CLAUDE.md §16.1).
export interface AntojoSuggestionInput {
  amount: number; // monto escrito (COP); 0 si aún no hay
  cap: number; // tope POR COMPRA bajo el cual se sugiere antojo
  remembered: boolean | null; // si la última vez ese concepto fue antojo; null si es nuevo
}
