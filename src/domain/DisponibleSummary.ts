// El disponible real y de dónde sale (Etapa 3, D16, D17 y D31): "En cuentas $X − fijos del mes sin pagar
// $Y". Todos los montos en pesos.
export interface DisponibleSummary {
  inAccounts: number; // Σ saldos de las cuentas de uso en pesos
  // Σ fijos del mes en curso sin pagar cuyo medio es una cuenta, salvo las que no suman (bolsas de ahorro y
  // cuentas en divisa). Incluye los de cuentas archivadas o borradas: esa plata igual tiene que salir.
  committed: number;
  total: number; // inAccounts − committed; puede ser negativo (D31)
  // cuánto tiene que entrar para cubrir lo comprometido (−total) cuando total < 0 y committed > 0; con
  // una cuenta en negativo incluye el sobregiro. Si no queda nada comprometido, 0.
  shortfall: number;
  // false si el mes en curso aún no tiene fijos generados (p.ej. el día 1 sin señal): entonces
  // `committed` es 0 porque no hay nada que contar, no porque todo esté pagado (D31).
  fixedsGenerated: boolean;
}
