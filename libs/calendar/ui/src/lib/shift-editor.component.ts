import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import {
  fromLocalIsoDate,
  isCalendarDate,
  longDateLabel,
  SHIFT_LABELS,
  ShiftDraft,
  ShiftEntry,
  ShiftType,
  toLocalIsoDate,
} from '@shiftly/shared-models';

export interface ShiftEditorModel {
  date: string;
  entry?: ShiftEntry;
  initialType: ShiftType;
}

@Component({
  selector: 'shiftly-shift-editor',
  templateUrl: './shift-editor.component.html',
  styleUrl: './shift-editor.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShiftEditorComponent {
  readonly today = input('');
  readonly model = input<ShiftEditorModel | null>(null);
  readonly pickupName = input<string>();
  readonly shifts = input<ReadonlyMap<string, ShiftEntry>>();
  readonly error = input('');
  readonly busy = input(false);
  readonly readonly = input(false);
  readonly dismissed = output<void>();
  readonly save = output<ShiftDraft[]>();
  readonly remove = output<void>();
  readonly selectedType = signal<ShiftType>('early');
  readonly note = signal('');
  readonly additional = signal<ShiftDraft[]>([]);
  readonly validationError = signal('');
  readonly types: readonly ShiftType[] = ['early', 'late', 'night'];
  readonly labels = SHIFT_LABELS;

  constructor() {
    effect(() => {
      const model = this.model();
      this.additional.set([]);
      this.validationError.set('');
      if (model) {
        this.selectedType.set(model.entry?.type ?? model.initialType);
        this.note.set(model.entry?.note ?? '');
      }
    });
  }

  dateLabel(): string {
    const model = this.model();
    return model ? longDateLabel(model.date) : '';
  }

  updateNote(event: Event): void {
    this.note.set((event.target as HTMLTextAreaElement).value);
  }

  addShift(): void {
    const model = this.model();
    if (!model || model.entry || this.busy()) return;
    const shifts = this.additional();
    const last = shifts[shifts.length - 1];
    const next = fromLocalIsoDate(last?.date || model.date);
    const occupied = new Set([
      model.date,
      ...shifts.map((shift) => shift.date),
    ]);
    do {
      next.setDate(next.getDate() + 1);
    } while (
      occupied.has(toLocalIsoDate(next)) ||
      this.shifts()?.has(toLocalIsoDate(next))
    );
    this.additional.set([
      ...shifts,
      { date: toLocalIsoDate(next), type: last?.type ?? this.selectedType() },
    ]);
  }

  changeShift(index: number, patch: Partial<ShiftDraft>): void {
    this.validationError.set('');
    this.additional.update((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  removeShift(index: number): void {
    this.validationError.set('');
    this.additional.update((rows) => rows.filter((_, i) => i !== index));
  }

  submit(): void {
    const model = this.model();
    if (!model || this.busy() || this.readonly()) return;
    const note = this.note().trim();
    const first = {
      date: model.date,
      type: this.selectedType(),
      ...(note ? { note } : {}),
    };
    const dates = new Set([model.date]);
    for (const { date } of this.additional()) {
      if (!isCalendarDate(date)) {
        this.validationError.set('Bitte wähle für jeden Dienst ein Datum.');
        return;
      }
      if (date < this.today()) {
        this.validationError.set(
          'Vergangene Tage können nicht mehr geändert werden.',
        );
        return;
      }
      if (dates.has(date) || this.shifts()?.has(date)) {
        this.validationError.set(
          `Der ${longDateLabel(date)} ist bereits belegt.`,
        );
        return;
      }
      dates.add(date);
    }
    this.save.emit([first, ...this.additional()]);
  }
}
