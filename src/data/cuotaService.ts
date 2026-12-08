// Orquesta el vínculo deuda ↔ cuota fija (CLAUDE.md §5.5, §5.6). El vínculo es IMPLÍCITO: un fijo
// 'abono a deuda' cuyo debtTargetId apunta a la deuda (tarjeta o crédito) ES su cuota. El fijo
// mensual es la fuente de verdad del estado de pago. Estas funciones coordinan repos (fijos +
// crédito) para que pagar/editar en un lado refleje en el otro. No tocan saldos directo: el pago
// real pasa por payFixed → transactionService.
//
// Nota: la SINCRONIZACIÓN DE MONTO (cuota del crédito ↔ fijo) es solo para créditos, porque la
// tarjeta no tiene un valor de cuota propio (su deuda se mueve con gastos/abonos). El pago en 1
// toque (`payLinkedCuota`) sí sirve para tarjetas y créditos por igual.
import { doc, serverTimestamp, writeBatch, type DocumentReference } from 'firebase/firestore';
import { listAll } from './crud';
import { suggestedFinanceCost } from '../domain/loanCost';
import { fixedTemplatesCol } from './collections';
import { updateLoan } from './loanRepository';
import {
  generateFixedMonthly,
  listFixedMonthlyForMonth,
  payFixed,
  syncMonthlyAmount,
} from './fixedMonthlyRepository';
import type {
  EntityRef,
  FixedObligationMonthly,
  FixedObligationTemplate,
  Loan,
} from '../domain/types';

const targetsLoan = (t: FixedObligationTemplate, loanId: string): boolean =>
  !t.archived && t.payKind === 'debt_payment' && t.debtTargetId === loanId;

/**
 * Paga en UN toque la cuota del mes desde la pantalla de la deuda (tarjeta o crédito): marca
 * pagado el fijo ligado (lo que crea el debt_payment y baja la deuda/saldo). Asegura que el fijo
 * del mes exista (lo genera si falta). No hace nada si no hay cuota ligada o ya está pagada.
 * Con el crédito (`loan`), la cuota lleva sus intereses y seguro calculados como al pagarla en el
 * modal (D1, Etapa 2, PR 9): el crédito baja solo el capital. Sin él (o en una tarjeta), todo es capital.
 */
export async function payLinkedCuota(
  uid: string,
  target: EntityRef,
  month: string,
  loan?: Pick<Loan, 'cachedBalance' | 'annualRate' | 'monthlyInsurance'> | null,
): Promise<void> {
  const findCuota = (monthlies: FixedObligationMonthly[]) =>
    monthlies.find((m) => m.payKind === 'debt_payment' && m.debtTargetId === target.id);
  let cuota = findCuota(await listFixedMonthlyForMonth(uid, month));
  // Generar el mes necesita conexión (Etapa 2, PR 3): solo se intenta si la cuota aún no existe, así
  // pagar una cuota ya generada sigue funcionando sin señal. La generación no duplica fijos.
  if (!cuota) {
    await generateFixedMonthly(uid, month);
    cuota = findCuota(await listFixedMonthlyForMonth(uid, month));
  }
  if (!cuota || cuota.status === 'paid') return;
  // `payFixed` rechaza con aviso una cuenta en divisa o que ya no existe (la deuda es en pesos, §5.1):
  // un fijo creado antes de la regla puede tenerla como medio.
  const financeCost =
    target.kind === 'loan' && loan ? suggestedFinanceCost(loan, cuota.budgetedAmount) : 0;
  await payFixed(uid, cuota, {
    amount: cuota.budgetedAmount,
    paymentMethod: cuota.paymentMethod,
    debtTarget: target,
    financeCost: financeCost > 0 ? financeCost : null,
  });
}

/**
 * Propaga el valor de la cuota del crédito a los fijos ligados (abono a deuda que apuntan a él):
 * actualiza el monto de la plantilla y de sus instancias del mes aún no pagadas (§5.6). Se llama
 * al editar el crédito si cambió la cuota. (Solo créditos: las tarjetas no tienen cuota propia.)
 */
export async function syncCuotaFromLoan(
  uid: string,
  loanId: string,
  amount: number,
  month: string,
): Promise<void> {
  const templates = await listAll(fixedTemplatesCol(uid));
  const linked = templates.filter((t) => targetsLoan(t, loanId));
  if (linked.length === 0) return;

  // Plantillas e instancias del mes cambian en UN batch atómico: si algo falla no queda la
  // plantilla con el monto nuevo y los fijos del mes con el viejo (cuotas desfasadas).
  const batch = writeBatch(fixedTemplatesCol(uid).firestore);
  const stamp = serverTimestamp();
  for (const t of linked) {
    const templateRef = doc(fixedTemplatesCol(uid), t.id) as unknown as DocumentReference;
    batch.update(templateRef, { budgetedAmount: amount, updatedAt: stamp });
    await syncMonthlyAmount(uid, t.id, month, amount, batch); // suma al batch, sin commitear
  }
  await batch.commit();
}

/**
 * Propaga el monto del fijo al crédito que apunta (si el destino es un crédito): actualiza su
 * cuota mensual (§5.6). Se llama al editar un fijo cuyo monto cambió. `loans` es la lista actual.
 */
export async function syncCuotaFromTemplate(
  uid: string,
  template: FixedObligationTemplate,
  amount: number,
  loans: Loan[],
): Promise<void> {
  if (template.payKind !== 'debt_payment' || !template.debtTargetId) return;
  const linkedLoan = loans.find((l) => l.id === template.debtTargetId);
  if (!linkedLoan || linkedLoan.monthlyPayment === amount) return;
  await updateLoan(uid, linkedLoan.id, { monthlyPayment: amount });
}
