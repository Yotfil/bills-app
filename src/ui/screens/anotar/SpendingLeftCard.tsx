import { Link } from 'react-router-dom';
import { formatCop } from '../../../lib/currency';
import { progressBarColor } from '../../../lib/progress';
import type { SpendingLeftCardProps } from './SpendingLeftCardProps';

// "Te queda para gastar este mes", con el ritmo por día (CLAUDE.md §16.1; maqueta: `anotar()`).
// El cálculo es del dominio (`spendingLeft`); aquí solo se pinta. Tocarla lleva al Resumen, que hace
// de "Gastos" hasta la Etapa 3. Sin presupuestos no hay contra qué medir: invita a crearlos.
export function SpendingLeftCard({ spending }: SpendingLeftCardProps) {
  if (!spending.hasPlan) {
    return (
      <Link
        to="/mas/fijos?tab=presupuestos"
        data-track="anotar_crear_presupuesto"
        className="rounded-2xl border border-dashed border-slate-300 bg-white p-3 text-center text-sm text-slate-600"
      >
        Define tus topes del mes para ver cuánto te queda para gastar ›
      </Link>
    );
  }

  const over = spending.left < 0;
  const usedRatio = spending.spent / spending.planned;
  const usedPercent = Math.min(100, Math.round(usedRatio * 100));
  const daysLabel = `${spending.daysLeft} ${spending.daysLeft === 1 ? 'día' : 'días'}`;
  return (
    <Link
      to="/resumen"
      data-track="anotar_te_queda"
      className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm"
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">Te queda para gastar este mes</p>
          <p className={`text-2xl font-bold ${over ? 'text-red-600' : 'text-slate-800'}`}>
            {formatCop(spending.left)}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-semibold text-slate-800">{formatCop(spending.perDay)}</p>
          <p className="text-xs text-slate-500">por día · {daysLabel}</p>
        </div>
      </div>
      <div
        role="progressbar"
        aria-label="Gastado del plan del mes"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={usedPercent}
        className="h-1.5 overflow-hidden rounded-full bg-slate-100"
      >
        <div
          // Mismos colores que las barras de los presupuestos (verde → naranja → rojo).
          className={`h-full rounded-full ${progressBarColor(usedRatio)}`}
          style={{ width: `${usedPercent}%` }}
        />
      </div>
    </Link>
  );
}
