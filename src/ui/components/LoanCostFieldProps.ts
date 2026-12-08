export interface LoanCostFieldProps {
  /** Intereses y seguro en dígitos crudos ('' = sin costo), como `MoneyInput`. */
  value: string;
  onChange: (digits: string) => void;
  /** El abono completo (COP), para mostrar cuánto baja el crédito. */
  amount: number;
}
