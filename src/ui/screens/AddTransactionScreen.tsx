import { useLocation, useNavigate } from 'react-router-dom';
import { TransactionForm } from './TransactionForm';
import type { TransactionFormPrefill } from './TransactionFormPrefill';

// Formulario completo de captura (CLAUDE.md §5.4). Se llega desde "Más opciones" de Anotar (§16.1)
// para lo que el formulario corto no cubre: divisa, nota, otra fecha, aumentos de presupuesto. Trae lo
// que ya se había escrito y, al guardar, vuelve a Anotar.
export function AddTransactionScreen() {
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as { prefill?: TransactionFormPrefill } | null)?.prefill;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4 p-4 pb-24">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-800">Nuevo movimiento</h1>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="text-sm text-slate-400 underline"
        >
          Cancelar
        </button>
      </header>
      {/* `replace`: el formulario ya guardado no queda en el historial. Si quedara, el gesto de
          "atrás" lo traería otra vez lleno y un toque en Guardar duplicaría el movimiento. */}
      <TransactionForm prefill={prefill} onDone={() => navigate('/', { replace: true })} />
    </div>
  );
}
