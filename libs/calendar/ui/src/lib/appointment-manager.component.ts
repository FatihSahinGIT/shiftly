import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';
import { AppointmentEntry, berlinDay } from '@shiftly/shared-models';

@Component({
  selector: 'shiftly-appointment-manager',
  templateUrl: './appointment-manager.component.html',
  styleUrl: './appointment-manager.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppointmentManagerComponent {
  readonly berlinDay = berlinDay;
  readonly pastMonth = input(false);
  readonly today = input('');
  readonly appointments = input.required<readonly AppointmentEntry[]>();
  readonly createRequested = output<void>();
  readonly editRequested = output<AppointmentEntry>();

  range(appointment: AppointmentEntry): string {
    const formatter = new Intl.DateTimeFormat('de-DE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    return `${formatter.format(new Date(appointment.startAt))} – ${formatter.format(new Date(appointment.endAt))}`;
  }
}
