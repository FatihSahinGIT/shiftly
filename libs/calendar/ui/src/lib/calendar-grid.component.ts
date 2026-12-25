import { CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import {
  AppointmentEntry,
  CalendarDay,
  PICKUP_PEOPLE,
  PickupAssignment,
  SHIFT_LABELS,
  ShiftEntry,
  ShiftType,
  toLocalIsoDate,
} from '@shiftly/shared-models';

@Component({
  selector: 'shiftly-calendar-grid',
  imports: [CdkDropList],
  templateUrl: './calendar-grid.component.html',
  styleUrl: './calendar-grid.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalendarGridComponent {
  readonly today = input('');
  readonly days = input.required<readonly CalendarDay[]>();
  readonly shifts = input.required<ReadonlyMap<string, ShiftEntry>>();
  readonly pickups = input.required<ReadonlyMap<string, PickupAssignment>>();
  readonly appointments =
    input.required<ReadonlyMap<string, AppointmentEntry[]>>();
  readonly admin = input(false);
  readonly family = input(false);
  readonly selectedType = input<ShiftType | null>(null);
  readonly daySelected = output<string>();
  readonly editShift = output<ShiftEntry>();
  readonly shiftDropped = output<{
    date: string;
    type: ShiftType;
    element: HTMLElement;
  }>();
  readonly weekdays = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  readonly labels = SHIFT_LABELS;
  readonly people = PICKUP_PEOPLE;
  readonly emptyTypes: ShiftType[] = [];
  readonly emptyAppointments: AppointmentEntry[] = [];

  drop(
    event: CdkDragDrop<ShiftType[]>,
    date: string,
    element: HTMLElement,
  ): void {
    const type = event.item.data as ShiftType;
    if (
      date >= this.today() &&
      this.admin() &&
      ['early', 'late', 'night'].includes(type)
    ) {
      this.shiftDropped.emit({ date, type, element });
    }
  }

  activate(date: string, shift: ShiftEntry | undefined): void {
    if (date < this.today()) {
      if (shift) this.editShift.emit(shift);
      return;
    }
    if (this.family() && shift) {
      this.daySelected.emit(date);
    } else if (this.family()) {
      return;
    } else if (shift && !(this.admin() && this.selectedType())) {
      this.editShift.emit(shift);
    } else {
      this.daySelected.emit(date);
    }
  }

  dropId(date: string): string {
    return `day-${date}`;
  }

  ariaLabel(
    day: CalendarDay,
    shift: ShiftEntry | undefined,
    pickup: PickupAssignment | undefined,
    appointments: readonly AppointmentEntry[],
  ): string {
    const base = new Intl.DateTimeFormat('de-DE', {
      day: 'numeric',
      month: 'long',
    }).format(new Date(`${day.date}T12:00:00`));
    const shiftLabel = shift
      ? `${this.labels[shift.type]}${shift.note ? `, ${shift.note}` : ''}`
      : 'keine Schicht';
    const pickupLabel = pickup?.person
      ? `${this.people[pickup.person].name} übernimmt die Abholung`
      : 'keine Abholung festgelegt';
    const catSittingLabel = pickup?.catSitting
      ? 'Katzensitting bei Azula'
      : 'kein Katzensitting';
    const appointmentLabel = appointments.length
      ? `Termine: ${appointments.map((appointment) => appointment.title).join(', ')}`
      : 'keine weiteren Termine';
    return `${base}, ${shiftLabel}, ${pickupLabel}, ${catSittingLabel}, ${appointmentLabel}`;
  }

  appointmentTime(appointment: AppointmentEntry, date: string): string {
    const start = new Date(appointment.startAt);
    const end = new Date(appointment.endAt);
    const time = new Intl.DateTimeFormat('de-DE', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const startDate = toLocalIsoDate(start);
    const endDate = toLocalIsoDate(new Date(end.getTime() - 1));
    if (startDate === endDate)
      return `${time.format(start)}–${time.format(end)}`;
    if (date === startDate) return `ab ${time.format(start)}`;
    if (date === endDate) return `bis ${time.format(end)}`;
    return 'läuft';
  }
}
