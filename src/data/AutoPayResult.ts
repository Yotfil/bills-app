// Resultado de una pasada de auto-pago de fijos (CLAUDE.md §5.3): cuántos se pagaron y cuántos
// fallaron (un fallo no detiene a los demás). Solo conteos: entra tal cual al registro de uso (§5.12).
export interface AutoPayResult {
  paid: number;
  failed: number;
}
