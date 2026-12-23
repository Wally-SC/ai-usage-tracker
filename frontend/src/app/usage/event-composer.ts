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
            placeholder="ex.: alice"
            autocomplete="off"
            required
            [value]="developerId()"
            (input)="onTextInput(developerId, $event)"
          />
        </label>

        <label>
          Ferramenta
          <select name="new-tool" [value]="tool()" (change)="onToolChange($event)">
            @for (item of toolOptions; track item.value) {
              <option [value]="item.value">{{ item.label }}</option>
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
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 1.15rem 1.25rem;
      margin-bottom: 1.5rem;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);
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
      color: #0f172a;
    }
    .composer-hint {
      margin: 0.2rem 0 0;
      font-size: 0.85rem;
      color: #475569;
    }
    code {
      background: #f1f5f9;
      padding: 0.1rem 0.35rem;
      border-radius: 4px;
      font-size: 0.8125rem;
    }
    .close-btn {
      padding: 0.35rem 0.75rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
      color: #475569;
      font: inherit;
      font-size: 0.85rem;
      cursor: pointer;
    }
    .close-btn:hover {
      background: #f8fafc;
      color: #0f172a;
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
      gap: 0.3rem;
      font-size: 0.8125rem;
      font-weight: 500;
      color: #334155;
    }
    input,
    select {
      padding: 0.5rem 0.7rem;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      font: inherit;
      color: #0f172a;
      background: #ffffff;
    }
    input:focus-visible,
    select:focus-visible,
    button:focus-visible {
      outline: 3px solid #93c5fd;
      outline-offset: 2px;
    }
    .submit-wrap {
      display: flex;
    }
    .submit-btn {
      width: 100%;
      padding: 0.55rem 1.1rem;
      border: 0;
      border-radius: 8px;
      background: #0f766e;
      color: #ffffff;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
    }
    .submit-btn:hover:not(:disabled) {
      background: #115e59;
    }
    .submit-btn:disabled {
      background: #94a3b8;
      cursor: not-allowed;
    }
    .feedback {
      margin: 0.9rem 0 0;
      padding: 0.75rem 0.9rem;
      border-radius: 8px;
      font-size: 0.875rem;
    }
    .feedback.error {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
    }
    .feedback.error ul {
      margin: 0.4rem 0 0;
      padding-left: 1.2rem;
    }
    .feedback.success {
      background: #f0fdf4;
      border: 1px solid #bbf7d0;
      color: #166534;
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
