import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import {
  longDateLabel,
  PICKUP_PEOPLE,
  PickupPerson,
} from '@shiftly/shared-models';

export interface PickupSelectorModel {
  date: string;
  selected?: PickupPerson;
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
  readonly selected = output<PickupPerson>();
  readonly removed = output<void>();
  readonly persons: readonly PickupPerson[] = ['fatih', 'hatice'];
  readonly people = PICKUP_PEOPLE;

  dateLabel(): string {
    const model = this.model();
    return model ? longDateLabel(model.date) : '';
  }
}
