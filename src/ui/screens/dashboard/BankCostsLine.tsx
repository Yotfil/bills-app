import { formatCop } from '../../../lib/currency';
import type { BankCostsLineProps } from './BankCostsLineProps';

// "Costos del banco este mes" bajo el resumen del mes (Etapa 2, PR 11; decisión del dueño 2026-12-10):
// 4x1000, comisiones, cuotas de manejo e intereses no cuentan en "Gastos" (D6), así que se ven aquí.
// Solo aparece si hay algo.
export function BankCostsLine({ amount }: BankCostsLineProps) {
  if (amount <= 0) return null;
  return (
    <p className="-mt-1 px-1 text-xs text-slate-500">
      Costos del banco este mes:{' '}
      <span className="font-semibold text-slate-700">{formatCop(amount)}</span>
    </p>
  );
}
