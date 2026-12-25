import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { NotificationSettingsComponent } from './notification-settings.component';
import { NotificationCenterComponent } from './notification-center.component';
import { AuthService } from '@shiftly/core-auth';
import { CalendarStore } from '@shiftly/calendar-data-access';
import {
  AppointmentEditorComponent,
  AppointmentEditorModel,
  AppointmentManagerComponent,
  CalendarGridComponent,
  ConfirmDialogComponent,
  PickupSelectorComponent,
  PickupSelectorModel,
  PickupSelection,
  ShiftEditorComponent,
  ShiftEditorModel,
  ShiftPaletteComponent,
} from '@shiftly/calendar-ui';
import {
  addMonths,
  AppointmentDraft,
  AppointmentEntry,
  berlinDay,
  nextBerlinMidnight,
  toLocalIsoDate,
  calendarDays,
  fromLocalIsoDate,
  isCalendarDate,
  monthLabel,
  PICKUP_PEOPLE,
  pickupPersonFor,
  SHIFT_LABELS,
  ShiftDraft,
  ShiftEntry,
  ShiftType,
  startOfMonth,
} from '@shiftly/shared-models';
import { MotionService } from '@shiftly/shared-ui';

interface PendingShift {
  date: string;
  type: ShiftType;
  element?: HTMLElement;
}

@Component({
  selector: 'shiftly-calendar-page',
  imports: [
    NotificationCenterComponent,
    NotificationSettingsComponent,
    AppointmentEditorComponent,
    AppointmentManagerComponent,
    CalendarGridComponent,
    ShiftPaletteComponent,
    ShiftEditorComponent,
    PickupSelectorComponent,
    ConfirmDialogComponent,
  ],
  templateUrl: './calendar-page.component.html',
  styleUrl: './calendar-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalendarPageComponent {
  readonly auth = inject(AuthService);
  readonly store = inject(CalendarStore);
  private readonly router = inject(Router);
  private readonly motion = inject(MotionService);
  private readonly page = viewChild<ElementRef<HTMLElement>>('page');
  private readonly grid = viewChild<ElementRef<HTMLElement>>('grid');

  readonly todayKey = signal(berlinDay());
  readonly month = signal(startOfMonth(fromLocalIsoDate(this.todayKey())));
  readonly pastMonth = computed(
    () =>
      toLocalIsoDate(this.month()).slice(0, 7) < this.todayKey().slice(0, 7),
  );
  readonly days = computed(() =>
    calendarDays(this.month(), fromLocalIsoDate(this.todayKey())),
  );
  readonly monthName = computed(() => monthLabel(this.month()));
  readonly selectedType = signal<ShiftType | null>(null);
  readonly editor = signal<ShiftEditorModel | null>(null);
  readonly editorPickupName = computed(() => {
    const date = this.editor()?.date;
    const person = date && this.store.pickupsByDate().get(date)?.person;
    return person ? PICKUP_PEOPLE[person].name : undefined;
  });
  readonly pickupDate = signal<string | null>(null);
  readonly pickupSelector = computed<PickupSelectorModel | null>(
    () => {
      const date = this.pickupDate();
      if (!date || date < this.todayKey()) return null;
      const shift = this.store.byDate().get(date);
      if (!shift) return null;
      const pickup = this.store.pickupsByDate().get(date);
      return {
        date,
        ownPerson: pickupPersonFor(this.auth.currentUser()?.username),
        selected: pickup?.person ?? undefined,
        catSitting: pickup?.catSitting ?? false,
        shiftType: shift.type,
      };
    },
    {
      // Keep an unsaved selection when events only concern other dates.
      equal: (a, b) =>
        a?.date === b?.date &&
        a?.ownPerson === b?.ownPerson &&
        a?.selected === b?.selected &&
        a?.catSitting === b?.catSitting &&
        a?.shiftType === b?.shiftType,
    },
  );
  readonly appointmentEditor = signal<AppointmentEditorModel | null>(null);
  readonly pending = signal<PendingShift | null>(null);
  readonly status = signal('');
  readonly dropListIds = computed(() =>
    this.days().map((day) => `day-${day.date}`),
  );
  readonly labels = SHIFT_LABELS;
  readonly people = PICKUP_PEOPLE;
  readonly appointmentsForMonth = computed(() => {
    const month = this.month();
    const start = new Date(month.getFullYear(), month.getMonth(), 1);
    const end = new Date(month.getFullYear(), month.getMonth() + 1, 1);
    return this.store
      .appointments()
      .filter(
        (appointment) =>
          new Date(appointment.endAt) > start &&
          new Date(appointment.startAt) < end,
      )
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
  });

  constructor() {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const today = berlinDay();
      this.todayKey.set(today);
      const appointment = this.appointmentEditor()?.entry;
      if (appointment && berlinDay(appointment.startAt) < today)
        this.appointmentEditor.set(null);
      const pending = this.pending();
      if (pending && pending.date < today) this.pending.set(null);
      timer = setTimeout(refresh, nextBerlinMidnight(today) - Date.now());
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    });
    effect((onCleanup) => {
      if (this.auth.currentUser() && !this.store.loading()) {
        onCleanup(this.store.watchPickups());
      }
    });
    const params = inject(ActivatedRoute).snapshot.queryParamMap;
    const date = params.get('date');
    const target = isCalendarDate(date) ? date : params.get('month') + '-01';
    if (isCalendarDate(target))
      this.month.set(startOfMonth(fromLocalIsoDate(target)));
    void this.store.load().then(() => {
      if (!isCalendarDate(date) || this.store.error()) return;
      const shift = this.store.byDate().get(date);
      if (!shift) {
        this.announce('Für diesen Tag ist kein Dienst mehr eingetragen.');
      } else if (this.auth.isAdmin()) {
        this.edit(shift);
      } else {
        this.selectDay(date);
      }
    });
    queueMicrotask(() => this.motion.enter(this.page()?.nativeElement));
  }

  changeMonth(direction: number): void {
    this.month.update((value) => addMonths(value, direction));
    this.motion.month(this.grid()?.nativeElement, direction);
  }

  today(): void {
    const direction =
      this.month() < startOfMonth(fromLocalIsoDate(this.todayKey())) ? 1 : -1;
    this.month.set(startOfMonth(fromLocalIsoDate(this.todayKey())));
    this.motion.month(this.grid()?.nativeElement, direction);
  }

  selectType(type: ShiftType): void {
    this.selectedType.update((current) => (current === type ? null : type));
  }

  selectDay(date: string): void {
    if (date < this.todayKey()) {
      const shift = this.store.byDate().get(date);
      if (shift) this.edit(shift);
      return;
    }
    if (!this.auth.isAdmin()) {
      if (!this.store.byDate().has(date)) return;
      this.pickupDate.set(date);
      return;
    }
    const type = this.selectedType();
    if (!type) {
      this.store.error.set('');
      this.editor.set({ date, initialType: 'early' });
      return;
    }
    this.requestSave({ date, type });
  }

  edit(entry: ShiftEntry): void {
    this.store.error.set('');
    this.editor.set({
      date: entry.date,
      entry,
      initialType: entry.type,
    });
  }

  drop(event: PendingShift): void {
    if (!this.auth.isAdmin()) return;
    this.requestSave(event);
  }

  confirmReplacement(): void {
    const pending = this.pending();
    this.pending.set(null);
    if (pending) void this.create(pending);
  }

  async saveEditor(drafts: ShiftDraft[]): Promise<void> {
    const model = this.editor();
    if (!model || !this.auth.isAdmin() || !drafts.length || this.store.saving())
      return;
    try {
      if (model.entry) {
        await this.store.update(model.entry.id, drafts[0]);
      } else {
        await this.store.createShifts(drafts);
      }
      this.editor.set(null);
      this.announce(
        drafts.length === 1
          ? 'Schicht wurde gespeichert.'
          : `${drafts.length} Dienste wurden gespeichert.`,
      );
    } catch {
      // CalendarStore exposes the user-facing error.
    }
  }

  async deleteEditor(): Promise<void> {
    const entry = this.editor()?.entry;
    if (!entry || !this.auth.isAdmin()) return;
    try {
      await this.store.delete(entry.id);
      this.editor.set(null);
      this.announce('Schicht wurde gelöscht.');
    } catch {
      // CalendarStore exposes the user-facing error.
    }
  }

  async selectPickup(selection: PickupSelection): Promise<void> {
    const model = this.pickupSelector();
    if (!model || this.auth.isAdmin()) return;
    try {
      await this.store.setPickup(
        model.date,
        selection.person,
        selection.catSitting,
      );
      this.pickupDate.set(null);
      const updates = [
        selection.person
          ? `${this.people[selection.person].name} übernimmt die Abholung.`
          : '',
        selection.catSitting
          ? 'Katzensitting bei Azula wurde eingetragen.'
          : '',
      ].filter(Boolean);
      this.announce(updates.join(' '));
    } catch {
      // CalendarStore exposes the user-facing error.
    }
  }

  async removePickup(): Promise<void> {
    const model = this.pickupSelector();
    if (!model || this.auth.isAdmin()) return;
    try {
      await this.store.removePickup(model.date);
      this.pickupDate.set(null);
      this.announce('Tagesplanung wurde entfernt.');
    } catch {
      // CalendarStore exposes the user-facing error.
    }
  }

  newAppointment(): void {
    if (this.pastMonth()) return;
    this.store.error.set('');
    const viewedMonth = this.month();
    const now = new Date();
    const start =
      now.getFullYear() === viewedMonth.getFullYear() &&
      now.getMonth() === viewedMonth.getMonth()
        ? nextHalfHour(now)
        : new Date(viewedMonth.getFullYear(), viewedMonth.getMonth(), 1, 9);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    this.appointmentEditor.set({
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    });
  }

  editAppointment(entry: AppointmentEntry): void {
    if (!this.auth.isAdmin() || berlinDay(entry.startAt) < this.todayKey())
      return;
    this.store.error.set('');
    this.appointmentEditor.set({
      entry,
      startAt: entry.startAt,
      endAt: entry.endAt,
    });
  }

  async saveAppointment(drafts: AppointmentDraft[]): Promise<void> {
    const model = this.appointmentEditor();
    if (
      !model ||
      !this.auth.isAdmin() ||
      !drafts.length ||
      this.store.appointmentSaving()
    )
      return;
    try {
      if (model.entry) {
        await this.store.updateAppointment(model.entry.id, drafts[0]);
      } else {
        await this.store.createAppointments(drafts);
      }
      this.appointmentEditor.set(null);
      this.announce(
        drafts.length === 1
          ? 'Termin wurde gespeichert.'
          : `${drafts.length} Termine wurden gespeichert.`,
      );
    } catch {
      // CalendarStore exposes the user-facing error.
    }
  }

  async deleteAppointment(): Promise<void> {
    const entry = this.appointmentEditor()?.entry;
    if (!entry || !this.auth.isAdmin()) return;
    try {
      await this.store.deleteAppointment(entry.id);
      this.appointmentEditor.set(null);
      this.announce('Termin wurde gelöscht.');
    } catch {
      // CalendarStore exposes the user-facing error.
    }
  }

  async logout(): Promise<void> {
    try {
      await this.auth.logout();
      await this.router.navigate(['/login']);
    } catch {
      this.announce(
        'Abmeldung fehlgeschlagen. Prüfe deine Verbindung und versuche es erneut.',
      );
    }
  }

  private requestSave(request: PendingShift): void {
    if (request.date < this.todayKey()) return;
    if (this.store.byDate().has(request.date)) {
      this.pending.set(request);
    } else {
      void this.create(request);
    }
  }

  private async create(request: PendingShift): Promise<void> {
    try {
      await this.store.create({ date: request.date, type: request.type });
      this.selectedType.set(null);
      this.motion.drop(request.element);
      this.announce(`${this.labels[request.type]} wurde eingetragen.`);
    } catch {
      // CalendarStore exposes the user-facing error.
    }
  }

  private announce(message: string): void {
    this.status.set(message);
    globalThis.setTimeout(() => this.status.set(''), 3500);
  }
}

function nextHalfHour(value: Date): Date {
  const date = new Date(value);
  date.setSeconds(0, 0);
  date.setMinutes(date.getMinutes() < 30 ? 30 : 60);
  return date;
}
