import type { AutoPaySkip } from '../domain/AutoPaySkip';

// Resultado de una pasada de auto-pago de fijos (CLAUDE.md §5.3): cuántos se pagaron, cuáles fallaron
// (un fallo no detiene a los demás; p.ej. sin conexión, y el watcher los reintenta al volver la señal)
// y cuáles se saltaron y por qué (D9, Etapa 2, PR 3). Al registro de uso (§5.12) solo van conteos.
export interface AutoPayResult {
  paid: number;
  failedIds: string[];
  skipped: AutoPaySkip[];
}
