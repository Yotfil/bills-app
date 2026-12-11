import { formatCop } from '../../../lib/currency';
import type { UnexplainedLineProps } from './UnexplainedLineProps';

// "Sin explicar" bajo el resumen del mes (D7; Etapa 2, PR 12): diferencias al cuadrar con "No sé". Solo
// aparece si hay algo. En el mes en curso, tocarla lleva a Cuentas, donde está la lista.
export function UnexplainedLine({ amount, onOpen }: UnexplainedLineProps) {
  if (amount <= 0) return null;
  const text = (
    <>
      Sin explicar al cuadrar:{' '}
      <span className="font-semibold text-amber-600">{formatCop(amount)}</span>
    </>
  );
  if (!onOpen) return <p className="-mt-1 px-1 text-xs text-slate-500">{text}</p>;
  return (
    <button
      data-track="sin_explicar_resumen"
      type="button"
      onClick={onOpen}
      className="-mt-1 px-1 text-left text-xs text-slate-500"
    >
      {text} ›
    </button>
  );
}
