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
  readonly save = output<AppointmentDraft>();
  readonly remove = output<void>();
  readonly title = signal('');
  readonly startAt = signal('');
  readonly endAt = signal('');
  readonly validationError = signal('');

  constructor() {
    effect(() => {
      const model = this.model();
      if (!model) return;
      this.title.set(model.entry?.title ?? '');
      this.startAt.set(
        toLocalInputValue(model.entry?.startAt ?? model.startAt),
      );
      this.endAt.set(toLocalInputValue(model.entry?.endAt ?? model.endAt));
      this.validationError.set('');
    });
  }

  updateTitle(event: Event): void {
    this.title.set((event.target as HTMLInputElement).value);
  }

  updateStart(event: Event): void {
    this.startAt.set((event.target as HTMLInputElement).value);
  }

  updateEnd(event: Event): void {
    this.endAt.set((event.target as HTMLInputElement).value);
  }

  submit(event: Event): void {
    event.preventDefault();
    const title = this.title().trim();
    const start = new Date(this.startAt());
    const end = new Date(this.endAt());
    if (!title) {
      this.validationError.set('Bitte gib einen Titel für den Termin ein.');
      return;
    }
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      this.validationError.set('Bitte gib Beginn und Ende vollständig ein.');
      return;
    }
    if (end <= start) {
      this.validationError.set('Das Ende muss nach dem Beginn liegen.');
      return;
    }
    this.validationError.set('');
    this.save.emit({
      title,
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    });
  }
}

function toLocalInputValue(value: string): string {
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
