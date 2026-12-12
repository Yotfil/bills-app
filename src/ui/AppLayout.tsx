import { NavLink, Outlet } from 'react-router-dom';
import { Home, Receipt, CalendarCheck, MoreHorizontal, PencilLine } from 'lucide-react';
import { Brand } from './components/Brand';
import { BudgetAlertWatcher } from './components/BudgetAlertWatcher';
import { MonthlyRolloverWatcher } from './components/MonthlyRolloverWatcher';
import { AutoPayWatcher } from './components/AutoPayWatcher';
import { UsageWatcher } from './components/UsageWatcher';
import { Toast } from './components/Toast';

// Esqueleto de la app autenticada: contenido + barra inferior con 5 destinos. Barra INTERINA del
// rediseño (CLAUDE.md §8 y §16): Anotar · Resumen · Registro · Mes · Más. La definitiva (Anotar · Gastos
// · Mes · Cuentas) llega al final de la Etapa 3. Cada destino lleva `data-track="nav_<destino>"` (T3):
// así el registro de uso distingue un toque en la barra de cualquier otro enlace a la misma ruta.

const navItemClass = ({ isActive }: { isActive: boolean }) =>
  `flex flex-1 flex-col items-center gap-0.5 py-2 text-xs ${
    isActive ? 'text-slate-900 font-semibold' : 'text-slate-400'
  }`;

export function AppLayout() {
  return (
    <div className="min-h-dvh bg-slate-50">
      {/* Registro de uso (analítica propia y descargable): no renderiza nada. Va ANTES del contenido
          para que sus efectos corran primero y cada pantalla registre eventos ya con su ruta. */}
      <UsageWatcher />
      {/* Header de marca: visible en toda la app una vez logueado (logo + "Mis Luks"). */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center justify-center px-4 py-3">
          <Brand size="sm" />
        </div>
      </header>

      <main className="mx-auto max-w-md">
        <Outlet />
      </main>

      {/* Carga automática de los fijos del mes si faltan (§5.10) + aviso de topes (§5.9). */}
      <MonthlyRolloverWatcher />
      {/* Auto-registro de gastos fijos en su día de cobro (§5.3): corre tras generarse el mes. */}
      <AutoPayWatcher />
      <BudgetAlertWatcher />
      {/* Aviso breve global (p.ej. "Guardado" con "Deshacer" tras anotar). */}
      <Toast />

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-md items-center">
          <NavLink data-track="nav_anotar" to="/" end className={navItemClass}>
            <PencilLine className="h-5 w-5" />
            Anotar
          </NavLink>
          <NavLink data-track="nav_resumen" to="/resumen" className={navItemClass}>
            <Home className="h-5 w-5" />
            Resumen
          </NavLink>
          <NavLink data-track="nav_registro" to="/registro" className={navItemClass}>
            <Receipt className="h-5 w-5" />
            Registro
          </NavLink>
          <NavLink data-track="nav_mes" to="/mes" className={navItemClass}>
            <CalendarCheck className="h-5 w-5" />
            Mes
          </NavLink>
          <NavLink data-track="nav_mas" to="/mas" className={navItemClass}>
            <MoreHorizontal className="h-5 w-5" />
            Más
          </NavLink>
        </div>
      </nav>
    </div>
  );
}
