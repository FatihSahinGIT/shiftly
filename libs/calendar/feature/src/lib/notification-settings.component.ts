import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NotificationService } from '@shiftly/core-data-access';

@Component({
  selector: 'shiftly-notification-settings',
  templateUrl: './notification-settings.component.html',
  styleUrl: './notification-settings.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationSettingsComponent {
  readonly push = inject(NotificationService);
}
