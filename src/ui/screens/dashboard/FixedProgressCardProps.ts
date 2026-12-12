export interface FixedProgressCardProps {
  paid: number;
  unpaid: number; // sin pagar (los "no aplica" no cuentan)
  total: number; // pagados + sin pagar
}
