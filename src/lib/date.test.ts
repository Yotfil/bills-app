import { describe, it, expect } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import {
  addMonths,
  captureMoment,
  daysAgoDateInput,
  daysInMonthOf,
  formatMonthName,
  isDateInputValue,
  recentMonthKeys,
  transactionPeriodMonth,
} from './date';

describe('addMonths', () => {
  it('desplaza meses cruzando el cambio de año', () => {
    expect(addMonths('2026-06', -1)).toBe('2026-05');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });
});

describe('recentMonthKeys', () => {
  it('devuelve las últimas N claves de mes en orden ascendente, terminando en endMonth', () => {
    expect(recentMonthKeys(3, '2026-06')).toEqual(['2026-04', '2026-05', '2026-06']);
  });

  it('cruza el cambio de año', () => {
    expect(recentMonthKeys(3, '2026-01')).toEqual(['2025-11', '2025-12', '2026-01']);
  });

  it('count=1 es solo el mes final', () => {
    expect(recentMonthKeys(1, '2026-06')).toEqual(['2026-06']);
  });
});

describe('transactionPeriodMonth', () => {
  // 15 de junio 2026 a mediodía local.
  const juneDate = Timestamp.fromDate(new Date(2026, 5, 15, 12, 0, 0));

  it('usa periodMonth cuando existe (fijo pagado por adelantado)', () => {
    expect(transactionPeriodMonth({ periodMonth: '2026-07', date: juneDate })).toBe('2026-07');
  });

  it('cae al mes de la fecha cuando periodMonth es null', () => {
    expect(transactionPeriodMonth({ periodMonth: null, date: juneDate })).toBe('2026-06');
  });
});

describe('daysAgoDateInput', () => {
  it('hoy, ayer y anteayer como fecha local', () => {
    const now = new Date(2026, 11, 5, 9, 30);
    expect(daysAgoDateInput(0, now)).toBe('2026-12-05');
    expect(daysAgoDateInput(1, now)).toBe('2026-12-04');
    expect(daysAgoDateInput(2, now)).toBe('2026-12-03');
  });

  it('cruza el cambio de mes y de año', () => {
    expect(daysAgoDateInput(1, new Date(2026, 2, 1, 8, 0))).toBe('2026-02-28');
    expect(daysAgoDateInput(2, new Date(2027, 0, 1, 23, 59))).toBe('2026-12-30');
  });
});

describe('daysInMonthOf', () => {
  it('cuenta los días del mes de la fecha (meses de 30 y 31)', () => {
    expect(daysInMonthOf(new Date(2026, 11, 5))).toBe(31);
    expect(daysInMonthOf(new Date(2026, 3, 30))).toBe(30);
  });

  it('febrero tiene 28 días, o 29 en año bisiesto', () => {
    expect(daysInMonthOf(new Date(2026, 1, 10))).toBe(28);
    expect(daysInMonthOf(new Date(2028, 1, 10))).toBe(29);
  });
});

describe('captureMoment', () => {
  // Los gastos anotados a mano guardan la fecha a mediodía: la hora real sale de `createdAt`.
  const day = Timestamp.fromDate(new Date(2026, 11, 5, 12, 0, 0));

  it('es el día del movimiento a la hora en que se anotó', () => {
    const createdAt = Timestamp.fromDate(new Date(2026, 11, 5, 8, 15, 0));
    expect(captureMoment(day, createdAt)).toBe(new Date(2026, 11, 5, 8, 15, 0).getTime());
  });

  it('desempata dos gastos del mismo día por la hora en que se anotaron', () => {
    const early = captureMoment(day, Timestamp.fromDate(new Date(2026, 11, 5, 8, 0)));
    const late = captureMoment(day, Timestamp.fromDate(new Date(2026, 11, 5, 19, 0)));
    expect(late).toBeGreaterThan(early);
  });

  it('un gasto de ayer anotado hoy sigue siendo de ayer (manda la fecha del movimiento)', () => {
    const yesterday = Timestamp.fromDate(new Date(2026, 11, 4, 12, 0, 0));
    const typedToday = Timestamp.fromDate(new Date(2026, 11, 5, 20, 0, 0));
    const todayEarly = captureMoment(day, Timestamp.fromDate(new Date(2026, 11, 5, 7, 0)));
    expect(captureMoment(yesterday, typedToday)).toBeLessThan(todayEarly);
    expect(captureMoment(yesterday, typedToday)).toBe(new Date(2026, 11, 4, 20, 0).getTime());
  });

  it('sin createdAt (escritura aún pendiente) usa la hora de ahora', () => {
    const now = new Date(2026, 11, 5, 21, 40, 0).getTime();
    expect(captureMoment(day, null, now)).toBe(now);
    expect(captureMoment(day, undefined, now)).toBe(now);
  });
});

describe('isDateInputValue', () => {
  it('acepta una fecha completa', () => {
    expect(isDateInputValue('2026-12-06')).toBe(true);
  });

  it('rechaza el campo vacío, una fecha a medias y un día que no existe', () => {
    expect(isDateInputValue('')).toBe(false);
    expect(isDateInputValue('2026-12')).toBe(false);
    expect(isDateInputValue('2026-02-31')).toBe(false);
  });
});

describe('formatMonthName', () => {
  it('da solo el nombre del mes, en minúscula (para "Aún no se generan los fijos de enero")', () => {
    expect(formatMonthName('2027-01')).toBe('enero');
    expect(formatMonthName('2026-12')).toBe('diciembre');
  });
});
