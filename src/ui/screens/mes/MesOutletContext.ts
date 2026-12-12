// Lo que la pantalla Mes comparte con sus vistas (Fijos y Presupuestos): el mes que se está mirando. Va
// en el layout para que no se pierda al pasar de una vista a la otra.
export interface MesOutletContext {
  month: string; // 'YYYY-MM'
  setMonth: (month: string) => void;
}
