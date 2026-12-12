import { NavLink } from 'react-router-dom';

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `flex-1 rounded-lg px-3 py-2 text-center text-sm font-medium transition ${
    isActive ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'
  }`;

// Las dos vistas de Mes. Son enlaces y no pestañas con estado: cada vista tiene su ruta (T3), así el
// registro de uso las distingue como pantallas (`scrubPath` descarta la query).
export function MesTabs() {
  return (
    <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
      <NavLink to="/mes" end className={tabClass}>
        Fijos
      </NavLink>
      <NavLink to="/mes/presupuestos" className={tabClass}>
        Presupuestos
      </NavLink>
    </div>
  );
}
