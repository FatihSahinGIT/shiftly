import {
  ChangeDetectionStrategy,
  Component,
  computed,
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
  ownPerson: PickupPerson | null;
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
  readonly people = PICKUP_PEOPLE;
  readonly takingPickup = signal(false);
  readonly catSitting = signal(false);
  readonly otherPerson = computed(() => {
    const model = this.model();
    return model?.selected && model.selected !== model.ownPerson
      ? model.selected
      : null;
  });
  readonly canSave = computed(() => {
    const model = this.model();
    if (!model) return false;
    if (this.takingPickup() && model.ownPerson) return true;
    if (model.shiftType !== 'early') return false;
    return this.otherPerson()
      ? this.catSitting() !== !!model.catSitting
      : this.catSitting();
  });

  constructor() {
    effect(() => {
      const model = this.model();
      this.takingPickup.set(
        !!model?.ownPerson && model.selected === model.ownPerson,
      );
      this.catSitting.set(model?.catSitting ?? false);
    });
  }

  togglePickup(): void {
    this.takingPickup.update((selected) => !selected);
  }

  toggleCatSitting(): void {
    this.catSitting.update((selected) => !selected);
  }

  submit(): void {
    const model = this.model();
    if (!model || !this.canSave() || this.busy()) return;
    this.selected.emit({
      person: this.takingPickup() ? model.ownPerson : this.otherPerson(),
      catSitting: model.shiftType === 'early' && this.catSitting(),
    });
  }

  dateLabel(): string {
    const model = this.model();
    return model ? longDateLabel(model.date) : '';
  }
}
