import { describe, expect, it } from 'vitest';
import {
  autoPayDateInput,
  autoPayDebtTarget,
  autoPaySkipMessage,
  autoPaySkipReason,
  isAutoPayDue,
} from '../autoPay';
import { accountRef, cardRef, makeAccount, makeCard, makeFixed, makeLoan } from './fixtures';
import { Timestamp } from 'firebase/firestore';

// Auto-registro de gastos fijos en su día de cobro (CLAUDE.md §5.3).
describe('isAutoPayDue', () => {
  it('vence cuando hoy ya alcanzó/pasó el día, pendiente y sin auto previo', () => {
    const f = makeFixed({ autoPayDay: 29, status: 'pending' });
    expect(isAutoPayDue(f, 29)).toBe(true); // el mismo día
    expect(isAutoPayDue(f, 30)).toBe(true); // días después
    expect(isAutoPayDue(f, 28)).toBe(false); // antes del día
  });

  it('no vence sin día configurado', () => {
    expect(isAutoPayDue(makeFixed({ autoPayDay: null }), 15)).toBe(false);
    expect(isAutoPayDue(makeFixed({}), 15)).toBe(false); // ausente
  });

  it('no vence si ya no está pendiente', () => {
    expect(isAutoPayDue(makeFixed({ autoPayDay: 5, status: 'paid' }), 10)).toBe(false);
  });

  // Un pendiente que conserva su movimiento solo sale de una escritura a ciegas (p.ej. un dispositivo con
  // la versión vieja que destinó un fijo que otro ya había pagado; sin "Destinado" se lee pendiente).
  // Pagarlo de nuevo crearía un segundo movimiento.
  it('no vence si el fijo ya tiene su movimiento aunque figure pendiente', () => {
    const f = makeFixed({ autoPayDay: 5, status: 'pending', transactionId: 'txn-1' });
    expect(isAutoPayDue(f, 10)).toBe(false);
  });

  it('no vence si ya se auto-registró este mes (guard, persiste tras "Deshacer")', () => {
    const f = makeFixed({ autoPayDay: 5, status: 'pending', autoPaidAt: Timestamp.now() });
    expect(isAutoPayDue(f, 10)).toBe(false);
  });

  it('en meses cortos, el día 31 se dispara el último día del mes', () => {
    const f = makeFixed({ autoPayDay: 31, status: 'pending' });
    expect(isAutoPayDue(f, 28, 28)).toBe(true); // 28 de febrero (último día) → vence
    expect(isAutoPayDue(f, 27, 28)).toBe(false); // aún no
  });
});

// D9 (Etapa 2, PR 3): el auto-pago se fecha el día de cobro, no el día en que se abre la app.
describe('autoPayDateInput', () => {
  it('es el día de cobro dentro del mes del fijo', () => {
    expect(autoPayDateInput(makeFixed({ month: '2026-12', autoPayDay: 5 }))).toBe('2026-12-05');
  });

  it('en un mes corto cae el último día', () => {
    expect(autoPayDateInput(makeFixed({ month: '2027-02', autoPayDay: 31 }))).toBe('2027-02-28');
    expect(autoPayDateInput(makeFixed({ month: '2028-02', autoPayDay: 30 }))).toBe('2028-02-29');
  });

  it('sin día de cobro no hay fecha', () => {
    expect(autoPayDateInput(makeFixed({ month: '2026-12', autoPayDay: null }))).toBeNull();
  });
});

// D9: lo que no se puede auto-pagar se salta y se avisa, en vez de detener el resto.
describe('autoPaySkipReason', () => {
  const pesos = makeAccount({ id: 'cop-1' });
  const ctx = {
    accounts: [
      pesos,
      makeAccount({ id: 'usd-1', foreignCurrency: 'USD', foreignAmount: 10 }),
      makeAccount({ id: 'old', archived: true }),
    ],
    cards: [makeCard({ id: 'tc-1' }), makeCard({ id: 'tc-old', archived: true })],
    loans: [makeLoan({ id: 'carro' }), makeLoan({ id: 'pagado', archived: true })],
  };
  const fixed = (partial: Parameters<typeof makeFixed>[0]) =>
    makeFixed({ budgetedAmount: 100_000, paymentMethod: accountRef('cop-1'), ...partial });

  it('un fijo normal se puede auto-pagar', () => {
    expect(autoPaySkipReason(fixed({}), ctx)).toBeNull();
    expect(autoPaySkipReason(fixed({ paymentMethod: cardRef('tc-1') }), ctx)).toBeNull();
    const abono = fixed({ payKind: 'debt_payment', debtTargetId: 'carro' });
    expect(autoPaySkipReason(abono, ctx)).toBeNull();
  });

  it('un fijo en $0 se salta', () => {
    expect(autoPaySkipReason(fixed({ budgetedAmount: 0 }), ctx)).toBe('zero_amount');
  });

  it('un medio archivado o que ya no existe se salta', () => {
    expect(autoPaySkipReason(fixed({ paymentMethod: accountRef('old') }), ctx)).toBe(
      'payment_method_unavailable',
    );
    expect(autoPaySkipReason(fixed({ paymentMethod: accountRef('borrada') }), ctx)).toBe(
      'payment_method_unavailable',
    );
    expect(autoPaySkipReason(fixed({ paymentMethod: cardRef('tc-old') }), ctx)).toBe(
      'payment_method_unavailable',
    );
  });

  it('una cuenta en dólares se salta (los fijos son en pesos)', () => {
    expect(autoPaySkipReason(fixed({ paymentMethod: accountRef('usd-1') }), ctx)).toBe(
      'payment_method_foreign',
    );
  });

  it('un abono que sale de una tarjeta se salta (un abono sale de una cuenta)', () => {
    const abono = fixed({
      payKind: 'debt_payment',
      debtTargetId: 'carro',
      paymentMethod: cardRef('tc-1'),
    });
    expect(autoPaySkipReason(abono, ctx)).toBe('debt_payment_from_card');
  });

  it('un abono a una deuda archivada o que ya no existe se salta', () => {
    const archivada = fixed({ payKind: 'debt_payment', debtTargetId: 'pagado' });
    const inexistente = fixed({ payKind: 'debt_payment', debtTargetId: 'no-existe' });
    expect(autoPaySkipReason(archivada, ctx)).toBe('debt_target_unavailable');
    expect(autoPaySkipReason(inexistente, ctx)).toBe('debt_target_unavailable');
  });
});

describe('autoPaySkipMessage', () => {
  it('con un fijo dice cuál y por qué', () => {
    const message = autoPaySkipMessage([
      { fixedId: 'f1', name: 'Netflix', reason: 'payment_method_unavailable' },
    ]);
    expect(message).toMatch(/Netflix/);
    expect(message).toMatch(/archivado/);
    expect(message).toMatch(/en Mes/);
  });

  it('con varios los nombra todos', () => {
    const message = autoPaySkipMessage([
      { fixedId: 'f1', name: 'Netflix', reason: 'zero_amount' },
      { fixedId: 'f2', name: 'Cuota Carro', reason: 'debt_target_unavailable' },
    ]);
    expect(message).toMatch(/2 fijos/);
    expect(message).toMatch(/Netflix, Cuota Carro/);
  });
});

describe('autoPayDebtTarget', () => {
  const ctx = {
    accounts: [],
    cards: [makeCard({ id: 'tc-1' })],
    loans: [makeLoan({ id: 'carro' })],
  };

  it('resuelve la tarjeta o el crédito del abono', () => {
    expect(
      autoPayDebtTarget(makeFixed({ payKind: 'debt_payment', debtTargetId: 'tc-1' }), ctx),
    ).toEqual(cardRef('tc-1'));
    expect(
      autoPayDebtTarget(makeFixed({ payKind: 'debt_payment', debtTargetId: 'carro' }), ctx),
    ).toEqual({ kind: 'loan', id: 'carro' });
  });

  it('un gasto no tiene deuda destino', () => {
    expect(autoPayDebtTarget(makeFixed({ payKind: 'expense' }), ctx)).toBeNull();
  });
});
