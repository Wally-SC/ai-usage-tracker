import { SquadOverview, TOOLS } from './usage.models';

/**
 * Exportação do painel do admin em CSV.
 *
 * Duas escolhas que parecem detalhe e não são:
 *
 *  - separador ";". O Excel em pt-BR usa a vírgula como separador decimal, e
 *    por isso lê CSV separado por ponto e vírgula. Com "," o arquivo abre com
 *    tudo numa coluna só.
 *  - BOM UTF-8 no começo. Sem ele o Excel no Windows lê o arquivo como
 *    Windows-1252 e "Previsão" vira "PrevisÃ£o".
 *
 * Os números saem com ponto decimal, formato que o Excel entende como número
 * ao importar um CSV, e não com a formatação de tela.
 */
export const CSV_BOM = '\ufeff';

const SEPARATOR = ';';

const escape = (value: string): string =>
  /[";\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

const row = (cells: readonly (string | number)[]): string =>
  cells.map((c) => escape(String(c))).join(SEPARATOR);

/** Nome com o mês dentro: dois exports seguidos não se sobrescrevem. */
export const overviewCsvFilename = (month: string): string => `ai-usage-${month}.csv`;

export const overviewToCsv = (overview: SquadOverview): string => {
  const header = [
    'developer_id',
    'mes',
    'custo_total_usd',
    'eventos',
    ...TOOLS.flatMap((tool) => [`${tool}_custo_usd`, `${tool}_eventos`, `${tool}_quantidade`]),
    'ultima_atividade',
  ];

  const lines = overview.developers.map((d) =>
    row([
      d.developer_id,
      d.month,
      d.total_cost_usd,
      d.total_events,
      ...TOOLS.flatMap((tool) => {
        const t = d.by_tool[tool];
        return [t.cost_usd, t.events, t.quantity];
      }),
      d.last_activity ?? '',
    ]),
  );

  // \r\n: é o fim de linha que o Excel espera num CSV.
  return CSV_BOM + [row(header), ...lines].join('\r\n') + '\r\n';
};
