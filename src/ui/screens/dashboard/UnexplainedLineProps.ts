export interface UnexplainedLineProps {
  amount: number; // lo sin explicar del mes, en pesos
  // Lleva a Cuentas, donde está la lista. Solo para el mes en curso (Cuentas muestra ese); en un mes pasado
  // la línea solo informa.
  onOpen?: () => void;
}
