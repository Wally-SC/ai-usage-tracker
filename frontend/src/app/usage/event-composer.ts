import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { Subscription } from 'rxjs';

import { extractErrorMessages, SubmitEventState } from './dashboard-state';
import { formatUsd, toLocalDateTimeInput, toolLabel } from './format';
import { UsageApi } from './usage-api';
import { Tool, TOOLS, UsageEvent } from './usage.models';

@Component({
  selector: 'app-event-composer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="composer" aria-label="Registrar evento de uso">
      <div class="composer-header">
        <div>
          <h2>Registrar evento</h2>
          <p class="composer-hint">Envia um novo consumo para <code>POST /events</code> com UUID automático.</p>
        </div>
        <button type="button" class="close-btn" (click)="closed.emit()">Fechar</button>
      </div>

      <form class="composer-form" (submit)="submit($event)">
        <label>
          Developer
          <input
            name="new-developer"
            type="text"
            placeholder="ex.: dev-123"
            autocomplete="off"
            required
            [value]="developerId()"
            (input)="onTextInput(developerId, $event)"
          />
        </label>

        <label>
          Ferramenta
          <!--
            Cada option declara se está selecionada. Com [value] no <select>,
            o Angular escrevia a propriedade antes de as options existirem: a
            tela mostrava a primeira (Devin) e o POST ia com o valor do signal.
          -->
          <select name="new-tool" (change)="onToolChange($event)">
            @for (item of toolOptions; track item.value) {
              <option [value]="item.value" [selected]="item.value === tool()">{{ item.label }}</option>
            }
          </select>
        </label>

        <label>
          Quantidade
          <input
            name="new-quantity"
            type="number"
            step="any"
            min="0.0001"
            required
            [value]="quantity()"
            (input)="onTextInput(quantity, $event)"
          />
        </label>

        <label>
          Custo (USD)
          <input
            name="new-cost"
            type="number"
            step="any"
            min="0"
            required
            [value]="costUsd()"
            (input)="onTextInput(costUsd, $event)"
          />
        </label>

        <label class="timestamp-field">
          Data e hora
          <input
            name="new-timestamp"
            type="datetime-local"
            required
            [value]="timestamp()"
            (input)="onTextInput(timestamp, $event)"
          />
        </label>

        <div class="submit-wrap">
          <button type="submit" class="submit-btn" [disabled]="!canSubmit()">
            {{ isSubmitting() ? 'Enviando…' : 'Registrar' }}
          </button>
        </div>
      </form>

      @let current = state();
      @if (current.status === 'error') {
        <div class="feedback error" role="alert">
          <strong>Não foi possível registrar o evento.</strong>
          <ul>
            @for (message of current.messages; track message) {
              <li>{{ message }}</li>
            }
          </ul>
        </div>
      } @else if (current.status === 'success') {
        <p class="feedback success" role="status">
          Evento registrado para <strong>{{ current.event.developer_id }}</strong>
          ({{ successSummary(current.event) }}).
        </p>
      }
    </section>
  `,
  styles: `
    .composer {
      background: var(--bg-surface);
      border: 1px solid var(--border-soft);
      border-top: 3px solid var(--itau-orange);
      border-radius: 16px;
      padding: 1.3rem 1.5rem;
      margin-bottom: 1.5rem;
      box-shadow: 0 6px 18px rgba(16, 27, 51, 0.05);
    }
    .composer-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 1rem;
      margin-bottom: 1rem;
    }
    h2 {
      margin: 0;
      font-size: 1.05rem;
      color: var(--itau-blue-deep);
    }
    .composer-hint {
      margin: 0.25rem 0 0;
      font-size: 0.85rem;
      color: var(--text-muted);
    }
    code {
      background: var(--itau-blue-soft);
      color: var(--itau-blue);
      padding: 0.12rem 0.4rem;
      border-radius: 5px;
      font-size: 0.8125rem;
    }
    .close-btn {
      padding: 0.4rem 0.85rem;
      border: 1px solid var(--itau-blue-border);
      border-radius: 9px;
      background: var(--itau-blue-soft);
      color: var(--itau-blue);
      font: inherit;
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
    }
    .close-btn:hover {
      background: #dfe9f9;
    }
    .composer-form {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(10.5rem, 1fr));
      gap: 0.85rem;
      align-items: end;
    }
    .timestamp-field {
      min-width: 13rem;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      font-size: 0.8125rem;
      font-weight: 600;
      color: var(--itau-blue-deep);
    }
    input,
    select {
      padding: 0.6rem 0.8rem;
      border: 1px solid #cfd9ea;
      border-radius: 10px;
      font: inherit;
      color: var(--text-main);
      background: #fbfcfe;
    }
    input:focus,
    select:focus {
      background: #ffffff;
      border-color: var(--itau-blue);
    }
    input:focus-visible,
    select:focus-visible,
    button:focus-visible {
      outline: 3px solid var(--focus-ring);
      outline-offset: 2px;
    }
    .submit-wrap {
      display: flex;
    }
    .submit-btn {
      width: 100%;
      padding: 0.65rem 1.2rem;
      border: 0;
      border-radius: 10px;
      background: var(--itau-orange);
      color: #ffffff;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 3px 10px rgba(236, 112, 0, 0.22);
    }
    .submit-btn:hover:not(:disabled) {
      background: var(--itau-orange-hover);
    }
    .submit-btn:disabled {
      background: #b9c4d6;
      box-shadow: none;
      cursor: not-allowed;
    }
    .feedback {
      margin: 1rem 0 0;
      padding: 0.8rem 1rem;
      border-radius: 10px;
      font-size: 0.875rem;
    }
    .feedback.error {
      background: #fff5f5;
      border: 1px solid #feb2b2;
      color: #822727;
    }
    .feedback.error ul {
      margin: 0.4rem 0 0;
      padding-left: 1.2rem;
    }
    .feedback.success {
      background: var(--itau-blue-soft);
      border: 1px solid var(--itau-blue-border);
      color: var(--itau-blue-deep);
    }
  `,
})
export class EventComposer implements OnInit {
  private readonly api = inject(UsageApi);
  private request?: Subscription;

  readonly defaultDeveloper = input('');
  readonly created = output<UsageEvent>();
  readonly closed = output<void>();

  protected readonly toolOptions = TOOLS.map((value) => ({ value, label: toolLabel(value) }));

  protected readonly developerId = signal('');
  protected readonly tool = signal<Tool>('copilot');
  protected readonly quantity = signal('10');
  protected readonly costUsd = signal('0.10');
  protected readonly timestamp = signal('');
  protected readonly state = signal<SubmitEventState>({ status: 'idle' });

  protected readonly isSubmitting = computed(() => this.state().status === 'submitting');
  protected readonly canSubmit = computed(
    () =>
      this.developerId().trim() !== '' &&
      this.quantity().trim() !== '' &&
      this.costUsd().trim() !== '' &&
      this.timestamp().trim() !== '' &&
      !this.isSubmitting(),
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
  }

  ngOnInit(): void {
    const dev = this.defaultDeveloper().trim();
    if (dev) {
      this.developerId.set(dev);
    }
    this.timestamp.set(toLocalDateTimeInput(new Date()));
  }

  protected submit(event: Event): void {
    event.preventDefault();
    if (!this.canSubmit()) {
      return;
    }

    const parsedDate = new Date(this.timestamp());
    const isoTimestamp = Number.isNaN(parsedDate.getTime())
      ? this.timestamp()
      : parsedDate.toISOString();

    this.request?.unsubscribe();
    this.state.set({ status: 'submitting' });

    this.request = this.api
      .createEvent({
        event_id: generateUuid(),
        developer_id: this.developerId().trim(),
        tool: this.tool(),
        quantity: Number(this.quantity()),
        cost_usd: Number(this.costUsd()),
        timestamp: isoTimestamp,
      })
      .subscribe({
        next: (saved) => {
          this.state.set({ status: 'success', event: saved });
          this.created.emit(saved);
        },
        error: (err: unknown) => {
          this.state.set({ status: 'error', messages: extractErrorMessages(err) });
        },
      });
  }

  protected onTextInput(target: ReturnType<typeof signal<string>>, event: Event): void {
    target.set((event.target as HTMLInputElement).value);
  }

  protected onToolChange(event: Event): void {
    this.tool.set((event.target as HTMLSelectElement).value as Tool);
  }

  protected successSummary(event: UsageEvent): string {
    return `${toolLabel(event.tool)} · ${formatUsd(event.cost_usd)}`;
  }
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
