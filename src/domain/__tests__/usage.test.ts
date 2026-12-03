import { describe, it, expect } from 'vitest';
import {
  amountBucket,
  buildUsageExport,
  cleanProps,
  groupEventsByDay,
  scrubPath,
  usageDayKey,
  USAGE_SCHEMA_VERSION,
} from '../usage';
import type { UsageDay, UsageEvent } from '../usage';

// Registro de uso: analítica propia y descargable. Regla de privacidad: nunca conceptos ni
// montos exactos; un monto solo entra como rango.

const at = (y: number, m: number, d: number, h = 12, min = 0) =>
  new Date(y, m - 1, d, h, min).getTime();
const event = (ms: number, name = 'tap'): UsageEvent => ({ at: ms, name, screen: '/' });

describe('amountBucket', () => {
  it('clasifica un monto en su rango sin guardar el valor', () => {
    expect(amountBucket(0)).toBe('0');
    expect(amountBucket(4_999)).toBe('<5k');
    expect(amountBucket(5_000)).toBe('5k-15k');
    expect(amountBucket(14_999)).toBe('5k-15k');
    expect(amountBucket(15_000)).toBe('15k-50k');
    expect(amountBucket(199_999)).toBe('50k-200k');
    expect(amountBucket(999_999)).toBe('200k-1M');
    expect(amountBucket(1_000_000)).toBe('>1M');
  });

  it('usa el valor absoluto (un desfase negativo cae en el mismo rango)', () => {
    expect(amountBucket(-12_000)).toBe('5k-15k');
  });
});

describe('usageDayKey', () => {
  it('devuelve el día local con ceros a la izquierda', () => {
    expect(usageDayKey(at(2026, 3, 7))).toBe('2026-03-07');
  });

  it('un evento a las 23:59 pertenece a ese día y uno a las 00:00 al siguiente', () => {
    expect(usageDayKey(at(2026, 12, 31, 23, 59))).toBe('2026-12-31');
    expect(usageDayKey(at(2027, 1, 1, 0, 0))).toBe('2027-01-01');
  });
});

describe('scrubPath', () => {
  it('reemplaza los ids de documento por :id', () => {
    expect(scrubPath('/mas/cuentas/aB3xK9pQ2LmN7vRt/movimientos')).toBe(
      '/mas/cuentas/:id/movimientos',
    );
    expect(scrubPath('/mas/tarjetas/x9k2/movimientos')).toBe('/mas/tarjetas/:id/movimientos');
  });

  it('descarta query y hash (pueden traer filtros con ids)', () => {
    expect(scrubPath('/registro?cat=abc123')).toBe('/registro');
    expect(scrubPath('/mas/fijos?tab=presupuestos#x')).toBe('/mas/fijos');
  });

  it('deja intactas las rutas normales', () => {
    expect(scrubPath('/')).toBe('/');
    expect(scrubPath('/mas/presupuestos/historico')).toBe('/mas/presupuestos/historico');
  });
});

describe('cleanProps', () => {
  it('descarta undefined y valores no primitivos', () => {
    expect(cleanProps({ a: 1, b: undefined, c: { x: 1 }, d: 'ok', e: false, f: null })).toEqual({
      a: 1,
      d: 'ok',
      e: false,
      f: null,
    });
  });

  it('recorta textos largos y neutraliza números no finitos', () => {
    const cleaned = cleanProps({ msg: 'x'.repeat(500), n: Number.NaN });
    expect((cleaned?.msg as string).length).toBe(120);
    expect(cleaned?.n).toBeNull();
  });

  it('devuelve undefined si no queda nada que guardar', () => {
    expect(cleanProps(undefined)).toBeUndefined();
    expect(cleanProps({ a: undefined })).toBeUndefined();
  });
});

describe('groupEventsByDay', () => {
  it('separa los eventos por día conservando el orden', () => {
    const e1 = event(at(2026, 5, 1, 9), 'a');
    const e2 = event(at(2026, 5, 1, 22), 'b');
    const e3 = event(at(2026, 5, 2, 8), 'c');
    expect(groupEventsByDay([e1, e2, e3])).toEqual({
      '2026-05-01': [e1, e2],
      '2026-05-02': [e3],
    });
  });
});

describe('buildUsageExport', () => {
  it('ordena días y eventos, y cuenta el total', () => {
    const late = event(at(2026, 5, 2, 20));
    const early = event(at(2026, 5, 2, 8));
    const days: UsageDay[] = [
      { day: '2026-05-02', deviceId: 'b', appVersion: '1', events: [late, early] },
      { day: '2026-05-01', deviceId: 'a', appVersion: '1', events: [event(at(2026, 5, 1))] },
    ];
    const result = buildUsageExport(days, '0.13.0', new Date('2026-05-03T10:00:00Z'));

    expect(result.schemaVersion).toBe(USAGE_SCHEMA_VERSION);
    expect(result.exportedAt).toBe('2026-05-03T10:00:00.000Z');
    expect(result.appVersion).toBe('0.13.0');
    expect(result.totalEvents).toBe(3);
    expect(result.days.map((d) => d.day)).toEqual(['2026-05-01', '2026-05-02']);
    expect(result.days[1]!.events).toEqual([early, late]);
  });

  it('no muta los días recibidos', () => {
    const events = [event(2), event(1)];
    buildUsageExport([{ day: 'x', deviceId: 'a', appVersion: '1', events }], '1', new Date());
    expect(events.map((e) => e.at)).toEqual([2, 1]);
  });
});
