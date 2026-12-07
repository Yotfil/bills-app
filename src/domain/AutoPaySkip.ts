// Fijo que tocaba auto-pagar pero se saltó (D9, Etapa 2, PR 3): se avisa al dueño en vez de detener el
// resto. El nombre solo va al aviso en pantalla, nunca al registro de uso (§5.12).
export type AutoPaySkipReason =
  | 'zero_amount' // monto en $0: la validación lo rechazaría
  | 'payment_method_unavailable' // medio archivado o que ya no existe
  | 'payment_method_foreign' // cuenta en otra moneda: los fijos son en pesos (§5.1)
  | 'debt_payment_from_card' // un abono sale de una cuenta, no de una tarjeta (§11)
  | 'debt_target_unavailable'; // la tarjeta o crédito del abono está archivado o ya no existe

// Resultado de auto-pagar UN fijo, decidido con su copia del servidor: se pagó, ya no tocaba (otro
// dispositivo lo pagó, lo destinó o le cambió el día de cobro) o se saltó por un motivo.
export type AutoPayOutcome = 'paid' | 'not_due' | AutoPaySkipReason;

export interface AutoPaySkip {
  fixedId: string;
  name: string;
  reason: AutoPaySkipReason;
}
