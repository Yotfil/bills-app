// "Te queda para gastar este mes" (CLAUDE.md §16.1), con su ritmo por día.
export interface SpendingLeft {
  planned: number; // Σ topes de los presupuestos activos del mes
  spent: number; // gasto del mes que cuenta contra ese plan
  left: number; // planned − spent (negativo si ya se pasó)
  daysLeft: number; // días que faltan del mes, contando hoy
  perDay: number; // lo que queda entre los días que faltan (0 si ya no queda)
  hasPlan: boolean; // false si no hay presupuestos: no hay contra qué medir
}
