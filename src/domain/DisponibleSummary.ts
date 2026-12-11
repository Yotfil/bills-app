// El disponible real y de dónde sale (Etapa 3, D16, D17 y D31): "En cuentas $X − fijos del mes sin pagar
// $Y". Todos los montos en pesos.
export interface DisponibleSummary {
  inAccounts: number; // Σ saldos de las cuentas de uso en pesos
  committed: number; // Σ fijos del mes en curso sin pagar que salen de esas cuentas
  total: number; // inAccounts − committed; puede ser negativo (D31)
  // cuánto falta para cubrir los fijos del mes cuando total < 0 y queda alguno por pagar; si no, 0
  shortfall: number;
  // false si el mes en curso aún no tiene fijos generados (p.ej. el día 1 sin señal): entonces
  // `committed` es 0 porque no hay nada que contar, no porque todo esté pagado (D31).
  fixedsGenerated: boolean;
}
