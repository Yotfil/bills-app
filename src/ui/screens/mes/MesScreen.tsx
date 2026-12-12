import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { DisponibleRealBar } from '../../components/DisponibleRealBar';
import { MonthSelector } from '../../components/MonthSelector';
import { MesTabs } from './MesTabs';
import { useTodayKey } from '../../hooks/useTodayKey';
import { addMonths } from '../../../lib/date';
import type { MesOutletContext } from './MesOutletContext';

// Pantalla Mes (CLAUDE.md §8.3; Etapa 3, PR 3): lo que hay que pagar y los topes del mes. Es el marco
// común de sus dos vistas, cada una en su ruta (T3): Fijos (`/mes`) y Presupuestos
// (`/mes/presupuestos`). El mes que se mira vive aquí para que no se pierda al cambiar de vista.
export function MesScreen() {
  const currentMonth = useTodayKey().slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const context: MesOutletContext = { month, setMonth };

  return (
    <div className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-24">
      <DisponibleRealBar />
      <h1 className="text-xl font-bold text-slate-800">Mes</h1>
      <MonthSelector
        month={month}
        onPrev={() => setMonth(addMonths(month, -1))}
        onNext={() => setMonth(addMonths(month, 1))}
      />
      <MesTabs />
      <Outlet context={context} />
    </div>
  );
}
