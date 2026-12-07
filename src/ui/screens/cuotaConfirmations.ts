// Textos de confirmación de la cuota del mes, compartidos por Tarjetas y Créditos.

/**
 * Al deshacer el pago de una cuota enlazada con "Ya lo anoté" (D2, Etapa 2, PR 5): el abono lo anotó el
 * dueño y se conserva, así que la deuda NO vuelve a subir. Sin avisarlo, la cuota quedaría "Pendiente" y
 * pagarla otra vez abonaría dos veces.
 */
export const LINKED_CUOTA_UNDO_CONFIRM =
  '¿Deshacer? La cuota vuelve a pendiente y el abono que anotaste se conserva: la deuda no cambia. ' +
  'Si la vuelves a pagar, se abonaría otra vez.';

/** Al pagar una cuota marcada "Este mes no aplica" (D12): pagarla apaga la marca. */
export const NOT_APPLICABLE_CUOTA_PAY_CONFIRM =
  'Marcaste esta cuota como "no aplica" este mes. ¿Pagarla de todos modos?';
