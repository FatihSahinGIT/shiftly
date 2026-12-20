import {
  ChangeDetectionStrategy,
  Component,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import {
  longDateLabel,
  PICKUP_PEOPLE,
  PickupPerson,
  ShiftType,
} from '@shiftly/shared-models';

export interface PickupSelectorModel {
  date: string;
  selected?: PickupPerson;
  shiftType: ShiftType;
  catSitting?: boolean;
}

export interface PickupSelection {
  person: PickupPerson | null;
  catSitting: boolean;
}

@Component({
  selector: 'shiftly-pickup-selector',
  templateUrl: './pickup-selector.component.html',
  styleUrl: './pickup-selector.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PickupSelectorComponent {
  readonly model = input<PickupSelectorModel | null>(null);
  readonly busy = input(false);
  readonly dismissed = output<void>();
  readonly selected = output<PickupSelection>();
  readonly removed = output<void>();
  readonly persons: readonly PickupPerson[] = ['fatih', 'hatice'];
  readonly people = PICKUP_PEOPLE;
  readonly selectedPerson = signal<PickupPerson | null>(null);
  readonly catSitting = signal(false);

  constructor() {
    effect(() => {
      const model = this.model();
      this.selectedPerson.set(model?.selected ?? null);
      this.catSitting.set(model?.catSitting ?? false);
    });
  }

  selectPerson(person: PickupPerson): void {
    this.selectedPerson.update((selected) =>
      selected === person ? null : person,
    );
  }

  toggleCatSitting(): void {
    this.catSitting.update((selected) => !selected);
  }

  submit(): void {
    const person = this.selectedPerson();
    const catSitting = this.model()?.shiftType === 'early' && this.catSitting();
    if (!person && !catSitting) return;
    this.selected.emit({
      person,
      catSitting,
    });
  }

  dateLabel(): string {
    const model = this.model();
    return model ? longDateLabel(model.date) : '';
  }
}
