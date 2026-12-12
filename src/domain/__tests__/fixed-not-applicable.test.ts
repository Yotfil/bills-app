import { describe, expect, it } from 'vitest';
import { mesTotals } from '../mesFixeds';
import { isAutoPayDue } from '../autoPay';
import { makeFixed } from './fixtures';

// D12 (Etapa 2, PR 5): "Este mes no aplica" saca el fijo de pendientes sin tocar saldos ni contarlo
// como pagado. El estado guardado sigue en 'pending': la marca `notApplicable` es la que lo saca de las
// cuentas.
const luz = makeFixed({ id: 'luz', status: 'pending', budgetedAmount: 230_000 });
const agua = makeFixed({
  id: 'agua',
  status: 'pending',
  budgetedAmount: 45_000,
  notApplicable: true,
});
const arriendo = makeFixed({ id: 'arriendo', status: 'paid', paidAmount: 1_650_000 });

describe('Este mes no aplica', () => {
  it('no cuenta como pendiente ni como pagado, ni en el total', () => {
    const totals = mesTotals([luz, agua, arriendo]);
    expect(totals.unpaidAmount).toBe(230_000);
    expect(totals.paidAmount).toBe(1_650_000);
    expect(totals.counts).toEqual({ unpaid: 1, paid: 1, notApplicable: 1, total: 2 });
  });

  it('el auto-pago no lo paga', () => {
    expect(isAutoPayDue({ ...agua, autoPayDay: 1 }, 10)).toBe(false);
    expect(isAutoPayDue({ ...luz, autoPayDay: 1 }, 10)).toBe(true);
  });
});
