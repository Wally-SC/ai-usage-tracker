import { describe, expect, it } from 'vitest';

import { projectMonthEnd } from './projection';

const at = (iso: string) => new Date(iso);

describe('projectMonthEnd', () => {
  it('projeta o mês inteiro na proporção dos dias decorridos', () => {
    // 10 dias de 31 gastaram US$ 10 -> US$ 31 no mês.
    const p = projectMonthEnd(10, '2026-12', at('2026-12-10T12:00:00Z'));

    expect(p).not.toBeNull();
    expect(p!.projectedCostUsd).toBeCloseTo(31, 10);
    expect(p!.daysElapsed).toBe(10);
    expect(p!.daysInMonth).toBe(31);
  });

  it('usa o número de dias do mês, inclusive em fevereiro bissexto', () => {
    const p = projectMonthEnd(7, '2028-02', at('2028-02-07T00:00:00Z'));

    expect(p!.daysInMonth).toBe(29);
    expect(p!.projectedCostUsd).toBeCloseTo(29, 10);
  });

  it('não projeta mês já fechado: o total é o valor final', () => {
    expect(projectMonthEnd(42, '2026-11', at('2026-12-10T12:00:00Z'))).toBeNull();
  });

  it('não projeta mês no futuro', () => {
    expect(projectMonthEnd(42, '2027-03', at('2026-12-10T12:00:00Z'))).toBeNull();
  });

  it('não projeta no último dia do mês, porque já é o fechamento', () => {
    expect(projectMonthEnd(31, '2026-12', at('2026-12-31T23:00:00Z'))).toBeNull();
  });

  it('não projeta sem custo até agora', () => {
    expect(projectMonthEnd(0, '2026-12', at('2026-12-10T12:00:00Z'))).toBeNull();
  });

  it('devolve null para mês malformado', () => {
    expect(projectMonthEnd(10, 'abc', at('2026-12-10T12:00:00Z'))).toBeNull();
    expect(projectMonthEnd(10, '2026-13', at('2026-12-10T12:00:00Z'))).toBeNull();
  });

  it('no primeiro dia projeta o mês inteiro a partir dele', () => {
    const p = projectMonthEnd(3, '2026-12', at('2026-12-01T06:00:00Z'));

    expect(p!.daysElapsed).toBe(1);
    expect(p!.projectedCostUsd).toBeCloseTo(93, 10);
  });
});
