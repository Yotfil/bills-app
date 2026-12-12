import { Link } from 'react-router-dom';
import type { MesEmptyStateProps } from './MesEmptyStateProps';

// Mes sin fijos (§5.10): si ya hay fijos configurados, ofrece generarlos (lo normal es que se generen
// solos al entrar; el botón queda para un mes futuro o si falló sin señal). Si no, invita a configurarlos.
export function MesEmptyState({ templateCount, generating, onGenerate }: MesEmptyStateProps) {
  return (
    <div className="rounded-2xl bg-white p-5 text-center shadow-sm">
      {templateCount > 0 ? (
        <>
          <p className="text-slate-500">No has generado los fijos de este mes.</p>
          <button
            data-track="fijos_generar"
            type="button"
            onClick={onGenerate}
            disabled={generating}
            className="mt-3 rounded-xl bg-slate-800 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            Generar {templateCount} {templateCount === 1 ? 'fijo' : 'fijos'} del mes
          </button>
          <Link
            data-track="mes_configurar_fijos"
            to="/mas/fijos"
            className="mt-3 block text-sm text-slate-500 underline"
          >
            Configurar mis fijos
          </Link>
        </>
      ) : (
        <p className="text-slate-500">
          Aún no tienes fijos configurados.{' '}
          <Link
            data-track="mes_configurar_fijos"
            to="/mas/fijos"
            className="font-medium text-slate-700 underline"
          >
            Configúralos aquí
          </Link>
          .
        </p>
      )}
    </div>
  );
}
