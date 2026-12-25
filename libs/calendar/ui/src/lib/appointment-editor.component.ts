import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { AppointmentDraft, AppointmentEntry } from '@shiftly/shared-models';

export interface AppointmentEditorModel {
  entry?: AppointmentEntry;
  startAt: string;
  endAt: string;
}

@Component({
  selector: 'shiftly-appointment-editor',
  templateUrl: './appointment-editor.component.html',
  styleUrl: './appointment-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppointmentEditorComponent {
  readonly model = input<AppointmentEditorModel | null>(null);
  readonly busy = input(false);
  readonly dismissed = output<void>();
  readonly save = output<AppointmentDraft[]>();
  readonly error = input('');
  readonly remove = output<void>();
  readonly drafts = signal<AppointmentDraft[]>([]);
  readonly validationError = signal('');

  constructor() {
    effect(() => {
      const model = this.model();
      this.validationError.set('');
      this.drafts.set(
        model
          ? [
              {
                title: model.entry?.title ?? '',
                startAt: toLocalInputValue(
                  model.entry?.startAt ?? model.startAt,
                ),
                endAt: toLocalInputValue(model.entry?.endAt ?? model.endAt),
              },
            ]
          : [],
      );
    });
  }

  update(index: number, patch: Partial<AppointmentDraft>): void {
    this.validationError.set('');
    this.drafts.update((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  addAppointment(): void {
    const rows = this.drafts();
    const last = rows[rows.length - 1];
    if (!last || this.busy() || this.model()?.entry) return;
    this.drafts.set([
      ...rows,
      {
        title: '',
        startAt: nextDay(last.startAt),
        endAt: nextDay(last.endAt),
      },
    ]);
  }

  removeAppointment(index: number): void {
    this.validationError.set('');
    this.drafts.update((rows) => rows.filter((_, i) => i !== index));
  }

  submit(event: Event): void {
    event.preventDefault();
    if (this.busy()) return;
    const entries: AppointmentDraft[] = [];
    for (const draft of this.drafts()) {
      const title = draft.title.trim();
      const start = new Date(draft.startAt);
      const end = new Date(draft.endAt);
      const prefix =
        this.drafts().length > 1
          ? 'Termin ' + (entries.length + 1) + ' – '
          : '';
      if (!title) {
        this.validationError.set(
          prefix + 'Bitte gib einen Titel für den Termin ein.',
        );
        return;
      }
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        this.validationError.set(
          prefix + 'Bitte gib Beginn und Ende vollständig ein.',
        );
        return;
      }
      if (end <= start) {
        this.validationError.set(
          prefix + 'Das Ende muss nach dem Beginn liegen.',
        );
        return;
      }
      entries.push({
        title,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
      });
    }
    this.validationError.set('');
    this.save.emit(entries);
  }
}

function nextDay(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() + 1);
  return toLocalInputValue(date.toISOString());
}

function toLocalInputValue(value: string): string {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
