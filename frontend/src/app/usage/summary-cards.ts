import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { formatDateTime, formatMonthLabel, formatNumber, formatUsd } from './format';
import { projectMonthEnd } from './projection';
import { MonthlySummary, TOOLS } from './usage.models';

@Component({
  selector: 'app-summary-cards',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="summary-header">
      <h2>Resumo mensal</h2>
      <p class="context">
        <strong>{{ summary().developer_id }}</strong> · {{ monthLabel() }}
      </p>
    </div>

    <!--
      Uma figura dominante e duas de apoio, em vez de três cards iguais: o
      custo do mês é o número que a pessoa veio ver.
    -->
    <div class="cards">
      <section class="card hero">
        <span class="card-label">Custo total</span>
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

      <section class="card">
        <span class="card-label">Eventos</span>
        <strong class="card-value">{{ totalEvents() }}</strong>
        <span class="card-detail">{{ toolsDetail() }}</span>
      </section>

      <section class="card">
        <span class="card-label">Última atividade</span>
        <strong class="card-value small">{{ lastActivity() }}</strong>
        <span class="card-detail">Evento mais recente do mês</span>
      </section>
    </div>
  `,
  styles: `
    .summary-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 0.5rem;
      margin-bottom: 0.85rem;
      padding: 0 0.15rem;
    }
    h2 {
      margin: 0;
      font-size: 1.1rem;
      color: var(--itau-blue-deep);
    }
    /*
      Sem text-transform: capitalize. Em pt-BR ele capitalizava cada palavra
      do mês ("Dezembro De 2026"); quem capitaliza só a inicial é
      formatMonthLabel.
    */
    .context {
      margin: 0;
      font-size: 0.875rem;
      color: var(--text-muted);
    }
    .context strong {
      color: var(--itau-blue);
    }

    .cards {
      display: grid;
      grid-template-columns: 1.7fr 1fr 1fr;
      gap: 1.1rem;
    }
    @media (max-width: 54rem) {
      .cards {
        grid-template-columns: 1fr;
      }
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
    .card-value {
      font-size: 1.75rem;
      line-height: 1.2;
      color: var(--itau-blue-deep);
      font-variant-numeric: tabular-nums;
    }
    .card-value.small {
      font-size: 1.3rem;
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

    /* A previsão vive dentro do card do custo: é a leitura do mesmo número. */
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
  `,
})
export class SummaryCards {
  readonly summary = input.required<MonthlySummary>();

  /** Injetável para o teste não depender do relógio da máquina. */
  readonly now = input<Date>(new Date());

  protected readonly monthLabel = computed(() => formatMonthLabel(this.summary().month));
  protected readonly totalCost = computed(() => formatUsd(this.summary().total_cost_usd));
  protected readonly totalEvents = computed(() => formatNumber(this.summary().total_events));

  protected readonly costDetail = computed(() => {
    const s = this.summary();
    if (s.total_events === 0) {
      return 'Sem custos no mês';
    }
    return `Média de ${formatUsd(s.total_cost_usd / s.total_events)} por evento`;
  });

  protected readonly toolsDetail = computed(() => {
    const s = this.summary();
    const active = TOOLS.filter((tool) => s.by_tool[tool].events > 0).length;
    return `${active} de ${TOOLS.length} ferramentas ativas`;
  });

  protected readonly lastActivity = computed(() => {
    const last = this.summary().last_activity;
    return last ? formatDateTime(last) : 'Sem atividade no mês';
  });

  protected readonly forecast = computed(() => {
    const s = this.summary();
    const p = projectMonthEnd(s.total_cost_usd, s.month, this.now());
    if (!p) {
      return null;
    }
    return {
      // Arredondado ao centavo: é estimativa, e 4 casas sugeriria uma
      // precisão que a projeção não tem.
      value: formatUsd(Math.round(p.projectedCostUsd * 100) / 100),
      note: `No ritmo dos ${p.daysElapsed} primeiros dias, projetado para os ${p.daysInMonth} do mês.`,
    };
  });
}
