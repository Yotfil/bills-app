import type { Timestamp } from 'firebase/firestore';

export interface UserSettings {
  currency: 'COP';
  locale: string; // 'es-CO'
  onboardingCompleted: boolean;
  // Override MANUAL del tope de gasto hormiga POR MES ('YYYY-MM' → monto, §5.8). El tope es automático
  // cada mes (promedio de los meses más bajos); si el usuario lo edita un mes, se guarda aquí solo para
  // ese mes. Ausente para un mes = ese mes usa el tope automático. Permite ajustar varios meses sin
  // pisar los demás (vista mensual en /mes/presupuestos).
  hormigaCapOverrides?: Record<string, number>;
  // Tope POR COMPRA para SUGERIR "antojo" al anotar (CLAUDE.md §5.8, `domain/antojo.ts`): una compra
  // de hasta este monto se marca sola como antojo (etiqueta `hormiga`). NO es el tope mensual de
  // arriba. Ausente = $15.000 (`DEFAULT_ANTOJO_MAX`); lo cambia el dueño en Ajustes.
  antojoMaxPerPurchase?: number;
  schemaVersion: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
