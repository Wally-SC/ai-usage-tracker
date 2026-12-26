import { describe, expect, it } from 'vitest';

import { CSV_BOM, overviewCsvFilename, overviewToCsv } from './csv';
import { MonthlySummary, SquadOverview } from './usage.models';

const developer = (id: string, cost: number): MonthlySummary => ({
  developer_id: id,
  month: '2026-12',
  total_cost_usd: cost,
  total_events: 1,
  by_tool: {
    devin: { events: 1, quantity: 2, cost_usd: cost },
    copilot: { events: 0, quantity: 0, cost_usd: 0 },
    bedrock: { events: 0, quantity: 0, cost_usd: 0 },
  },
  last_activity: '2026-12-10T09:00:00Z',
});

const overview: SquadOverview = {
  month: '2026-12',
  total_cost_usd: 3,
  total_events: 2,
  developers: [developer('dev-123', 2), developer('dev-456', 1)],
};

describe('overviewToCsv', () => {
  it('abre com BOM e cabeçalho separado por ponto e vírgula', () => {
    const csv = overviewToCsv(overview);
    const [header] = csv.slice(CSV_BOM.length).split('\r\n');

    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(header.split(';')[0]).toBe('developer_id');
    expect(header).toContain('devin_custo_usd');
    expect(header).not.toContain(',');
  });

  it('escreve uma linha por developer, na ordem recebida', () => {
    const lines = overviewToCsv(overview).trimEnd().split('\r\n');

    expect(lines).toHaveLength(3);
    expect(lines[1].startsWith('dev-123;2026-12;2;1;')).toBe(true);
    expect(lines[2].startsWith('dev-456;2026-12;1;1;')).toBe(true);
  });

  it('usa ponto decimal, para o Excel ler como número', () => {
    const csv = overviewToCsv({ ...overview, developers: [developer('dev-123', 1.2345)] });

    expect(csv).toContain(';1.2345;');
  });

  it('escapa separador e aspas no identificador', () => {
    const csv = overviewToCsv({ ...overview, developers: [developer('dev;"x"', 1)] });

    expect(csv).toContain('"dev;""x"""');
  });

  it('não quebra quando o mês não tem atividade', () => {
    const vazio = { ...developer('dev-901', 0), total_events: 0, last_activity: null };
    const csv = overviewToCsv({ ...overview, developers: [vazio] });

    expect(csv.trimEnd().split('\r\n')[1].endsWith(';')).toBe(true);
  });

  it('põe o mês no nome do arquivo', () => {
    expect(overviewCsvFilename('2026-12')).toBe('ai-usage-2026-12.csv');
  });
});
