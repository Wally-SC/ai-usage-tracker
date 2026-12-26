import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { formatMonthLabel, formatNumber, formatPercent, formatUsd } from './format';
import { projectMonthEnd } from './projection';
import { SquadOverview as SquadOverviewData } from './usage.models';

/**
 * Visão do admin: o mês inteiro, de todo mundo, lido do mesmo GET /overview.
 * A tela por developer e esta bebem da mesma API — esta só pede a visão
 * agregada, que a de developer não tem permissão de pedir em produção.
 */
@Component({
  selector: 'app-squad-overview',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="summary-header">
      <div>
        <h2>Consumo da squad</h2>
        <p class="context">{{ monthLabel() }} · {{ developerCount() }}</p>
      </div>
      <button type="button" class="export-btn" (click)="exportCsv.emit()">
        Exportar CSV
      </button>
    </div>

    <section class="card hero">
      <span class="card-label">Custo total da squad</span>
      <strong class="hero-value">{{ totalCost() }}</strong>
      <span class="card-detail">{{ costDetail() }}</span>

      @if (forecast(); as f) {
        <p class="forecast">
          <span class="forecast-label">Previsão de fechamento</span>
          <strong class="forecast-value">{{ f.value }}</strong>
          <span class="forecast-note">{{ f.note }}</span>
        </p>
      }
    </section>

    <div class="table-wrap">
      <table>
        <caption class="sr-only">Consumo por pessoa desenvolvedora em {{ monthLabel() }}</caption>
        <thead>
          <tr>
            <th scope="col">Developer</th>
            <th scope="col">Custo no mês</th>
            <th scope="col">Participação</th>
            <th scope="col">Eventos</th>
            <th scope="col">Previsão</th>
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track row.developerId) {
            <tr [class.inactive]="row.inactive">
              <td>
                <button type="button" class="dev-link" (click)="inspect.emit(row.developerId)">
                  {{ row.developerId }}
                </button>
              </td>
              <td class="num">{{ row.cost }}</td>
              <td class="share-cell">
                <span class="meter" aria-hidden="true">
                  <span class="meter-fill" [style.width.%]="row.sharePercent"></span>
                </span>
                <span class="share-text">{{ row.share }}</span>
              </td>
              <td class="num">{{ row.events }}</td>
              <td class="num muted">{{ row.forecast }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>

    @if (hasMore()) {
      <button type="button" class="load-more" (click)="loadMore.emit()">
        Carregar mais developers
      </button>
    }
  `,
  styles: `
    .summary-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: 0.75rem;
      margin-bottom: 0.85rem;
      padding: 0 0.15rem;
    }
    h2 {
      margin: 0;
      font-size: 1.1rem;
      color: var(--itau-blue-deep);
    }
    .context {
      margin: 0.15rem 0 0;
      font-size: 0.875rem;
      color: var(--text-muted);
    }

    .export-btn {
      border: 1px solid var(--itau-blue-border);
      background: var(--bg-surface);
      color: var(--itau-blue);
      border-radius: 999px;
      padding: 0.45rem 1.1rem;
      font: inherit;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
    }
    .export-btn:hover {
      background: #f2f6ff;
    }

    .card {
      background: var(--bg-surface);
      border: 1px solid var(--border-soft);
      border-radius: 18px;
      padding: 1.25rem 1.4rem;
      display: flex;
      flex-direction: column;
      gap: 0.3rem;
      box-shadow: 0 6px 18px rgba(16, 27, 51, 0.05);
    }
    .card.hero {
      background:
        radial-gradient(120% 140% at 0% 0%, #fff6ec 0%, rgba(255, 246, 236, 0) 58%),
        linear-gradient(170deg, #f7faff 0%, var(--bg-surface) 46%);
      border-color: var(--itau-blue-border);
      box-shadow: 0 10px 26px rgba(0, 51, 153, 0.08);
    }
    .card-label {
      color: var(--text-muted);
      font-size: 0.8125rem;
      font-weight: 600;
    }
    .hero-value {
      font-size: 3rem;
      line-height: 1.05;
      letter-spacing: -0.025em;
      color: var(--itau-blue-deep);
      font-variant-numeric: tabular-nums;
    }
    .card-detail {
      color: var(--text-muted);
      font-size: 0.8rem;
    }

    .forecast {
      margin: 0.9rem 0 0;
      padding: 0.65rem 0.85rem;
      background: var(--itau-orange-soft);
      border: 1px solid #ffd9b3;
      border-radius: 12px;
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .forecast-label {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--itau-orange-text);
    }
    .forecast-value {
      font-size: 1.1rem;
      color: var(--itau-orange-text);
      font-variant-numeric: tabular-nums;
    }
    .forecast-note {
      font-size: 0.75rem;
      color: var(--text-muted);
      flex-basis: 100%;
    }

    .table-wrap {
      margin-top: 1.1rem;
      background: var(--bg-surface);
      border: 1px solid var(--border-soft);
      border-radius: 18px;
      box-shadow: 0 6px 18px rgba(16, 27, 51, 0.05);
      overflow: hidden;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.9rem;
    }
    th,
    td {
      padding: 0.8rem 1.1rem;
      text-align: left;
    }
    thead th {
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--text-muted);
      border-bottom: 1px solid var(--border-soft);
      background: #fbfcfe;
    }
    tbody tr + tr td {
      border-top: 1px solid var(--border-soft);
    }
    tbody tr.inactive td {
      color: var(--text-muted);
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .muted {
      color: var(--text-muted);
    }

    .dev-link {
      border: 0;
      background: none;
      padding: 0;
      font: inherit;
      font-weight: 600;
      color: var(--itau-blue);
      cursor: pointer;
      text-decoration: underline;
      text-underline-offset: 3px;
    }

    /* A barra mostra a proporção; o número ao lado diz o valor exato. */
    .share-cell {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      min-width: 11rem;
    }
    .meter {
      flex: 1;
      height: 8px;
      border-radius: 999px;
      background: #eef1f7;
      overflow: hidden;
    }
    .meter-fill {
      display: block;
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--itau-blue) 0%, var(--itau-orange) 100%);
    }
    .share-text {
      font-size: 0.8rem;
      color: var(--text-muted);
      font-variant-numeric: tabular-nums;
      min-width: 2.8rem;
      text-align: right;
    }

    .load-more {
      margin-top: 0.9rem;
      border: 1px solid var(--border-soft);
      background: var(--bg-surface);
      border-radius: 999px;
      padding: 0.5rem 1.2rem;
      font: inherit;
      font-size: 0.85rem;
      color: var(--itau-blue);
      cursor: pointer;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }

    @media (max-width: 44rem) {
      .share-cell {
        min-width: 7rem;
      }
      th,
      td {
        padding: 0.7rem 0.75rem;
      }
    }
  `,
})
export class SquadOverview {
  readonly overview = input.required<SquadOverviewData>();
  readonly hasMore = input(false);

  /** Injetável para o teste não depender do relógio da máquina. */
  readonly now = input<Date>(new Date());

  readonly inspect = output<string>();
  readonly loadMore = output<void>();
  readonly exportCsv = output<void>();

  protected readonly monthLabel = computed(() => formatMonthLabel(this.overview().month));
  protected readonly totalCost = computed(() => formatUsd(this.overview().total_cost_usd));

  protected readonly developerCount = computed(() => {
    const n = this.overview().developers.length;
    return n === 1 ? '1 developer' : `${n} developers`;
  });

  protected readonly costDetail = computed(() => {
    const o = this.overview();
    const active = o.developers.filter((d) => d.total_events > 0).length;
    if (active === 0) {
      return 'Nenhum consumo registrado no mês';
    }
    // Arredondada ao centavo: é média, e as 4 casas do micro-USD sugeririam
    // uma precisão que ela não tem.
    const average = Math.round((o.total_cost_usd / active) * 100) / 100;
    return `${formatNumber(o.total_events)} eventos · média de ${formatUsd(average)} por developer ativo`;
  });

  protected readonly forecast = computed(() => {
    const o = this.overview();
    const p = projectMonthEnd(o.total_cost_usd, o.month, this.now());
    if (!p) {
      return null;
    }
    return {
      value: formatUsd(Math.round(p.projectedCostUsd * 100) / 100),
      note: `No ritmo dos ${p.daysElapsed} primeiros dias, projetado para os ${p.daysInMonth} do mês.`,
    };
  });

  protected readonly rows = computed(() => {
    const o = this.overview();
    const now = this.now();
    // O maior custo define a escala da barra, e não o total: com muitas
    // pessoas, uma barra proporcional ao total fica invisível em todas.
    const biggest = o.developers.reduce((max, d) => Math.max(max, d.total_cost_usd), 0);

    return o.developers.map((d) => {
      const p = projectMonthEnd(d.total_cost_usd, d.month, now);
      return {
        developerId: d.developer_id,
        inactive: d.total_events === 0,
        cost: formatUsd(d.total_cost_usd),
        events: formatNumber(d.total_events),
        share: o.total_cost_usd > 0 ? formatPercent(d.total_cost_usd / o.total_cost_usd) : '—',
        sharePercent: biggest > 0 ? (d.total_cost_usd / biggest) * 100 : 0,
        forecast: p ? formatUsd(Math.round(p.projectedCostUsd * 100) / 100) : '—',
      };
    });
  });
}
