import { Navigate, useSearchParams } from 'react-router-dom';

// La pantalla Fijos pasó a ser Mes (Etapa 3, PR 3). Un enlace guardado a `/fijos` no se rompe, y el que
// apuntaba a su pestaña de presupuestos (`?tab=presupuestos`) llega a la vista Presupuestos de Mes.
export function FijosRedirect() {
  const [params] = useSearchParams();
  const to = params.get('tab') === 'presupuestos' ? '/mes/presupuestos' : '/mes';
  return <Navigate to={to} replace />;
}
