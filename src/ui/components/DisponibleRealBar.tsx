import { Link } from 'react-router-dom';
import { useDisponibleReal } from '../hooks/useDisponibleReal';
import { formatCop } from '../../lib/currency';

// Barra compacta con el Disponible real (número-héroe, §4), para tenerlo a mano en Fijos y Registro. El
// grande, con de dónde sale y cuánto falta, vive en Resumen (el dashboard). Toca para ir ahí.
export function DisponibleRealBar() {
  const { summary } = useDisponibleReal();

  return (
    <Link
      to="/resumen"
      className="flex items-center justify-between rounded-xl bg-white px-4 py-2 shadow-sm"
    >
      <span className="text-xs tracking-wide text-slate-400 uppercase">Disponible real</span>
      {/* Sin rojo aunque sea negativo (D31): calma, no culpa. */}
      <span className="text-sm font-bold text-slate-800">{formatCop(summary.total)}</span>
    </Link>
  );
}
