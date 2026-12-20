import { computed, Inject, Injectable, signal } from '@angular/core';
import { AuthService } from '@shiftly/core-auth';
import {
  AppointmentDraft,
  AppointmentEntry,
  PickupAssignment,
  PickupPerson,
  ShiftDraft,
  ShiftEntry,
  toLocalIsoDate,
} from '@shiftly/shared-models';
import {
  APPOINTMENT_REPOSITORY,
  AppointmentRepository,
} from './appointment.repository';
import { PICKUP_REPOSITORY, PickupRepository } from './pickup.repository';
import { SHIFT_REPOSITORY, ShiftRepository } from './shift.repository';

@Injectable({ providedIn: 'root' })
export class CalendarStore {
  private readonly entriesState = signal<ShiftEntry[]>([]);
  private readonly pickupsState = signal<PickupAssignment[]>([]);
  private readonly appointmentsState = signal<AppointmentEntry[]>([]);

  constructor(
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(SHIFT_REPOSITORY) private readonly repository: ShiftRepository,
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(PICKUP_REPOSITORY)
    private readonly pickupRepository: PickupRepository,
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(APPOINTMENT_REPOSITORY)
    private readonly appointmentRepository: AppointmentRepository,
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(AuthService) private readonly auth: CalendarAuthorizer,
  ) {}

  readonly entries = this.entriesState.asReadonly();
  readonly pickups = this.pickupsState.asReadonly();
  readonly appointments = this.appointmentsState.asReadonly();
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly pickupSaving = signal(false);
  readonly appointmentSaving = signal(false);
  readonly error = signal('');
  readonly byDate = computed(
    () => new Map(this.entriesState().map((entry) => [entry.date, entry])),
  );
  readonly pickupsByDate = computed(
    () => new Map(this.pickupsState().map((pickup) => [pickup.date, pickup])),
  );
  readonly appointmentsByDate = computed(() =>
    groupAppointmentsByDate(this.appointmentsState()),
  );

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const [entries, pickups, appointments] = await Promise.all([
        this.repository.list(),
        this.pickupRepository.list(),
        this.appointmentRepository.list(),
      ]);
      this.entriesState.set(entries);
      this.pickupsState.set(pickups);
      this.appointmentsState.set(appointments);
    } catch (error: unknown) {
      this.error.set(
        errorMessage(error, 'Kalenderdaten konnten nicht geladen werden.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  async create(draft: ShiftDraft): Promise<ShiftEntry> {
    const user = this.auth.requireAdmin();
    return this.save(() => this.repository.create(draft, user.id));
  }

  async update(id: string, draft: ShiftDraft): Promise<ShiftEntry> {
    this.auth.requireAdmin();
    return this.save(() => this.repository.update(id, draft));
  }

  async delete(id: string): Promise<void> {
    this.auth.requireAdmin();
    this.saving.set(true);
    this.error.set('');
    try {
      const deleted = this.entriesState().find((entry) => entry.id === id);
      await this.repository.delete(id);
      this.entriesState.update((entries) =>
        entries.filter((entry) => entry.id !== id),
      );
      if (deleted) {
        await this.pickupRepository.remove(deleted.date);
        this.pickupsState.update((pickups) =>
          pickups.filter((pickup) => pickup.date !== deleted.date),
        );
      }
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        'Schicht konnte nicht gelöscht werden.',
      );
      this.error.set(message);
      throw new Error(message);
    } finally {
      this.saving.set(false);
    }
  }

  async setPickup(
    date: string,
    person: PickupPerson | null,
    catSitting = false,
  ): Promise<PickupAssignment> {
    const user = this.auth.requireFamily();
    const shift = this.byDate().get(date);
    if (!shift) {
      const message =
        'Eine Tagesplanung kann nur für einen Diensttag festgelegt werden.';
      this.error.set(message);
      throw new Error(message);
    }
    if (!person && !catSitting) {
      const message = 'Wähle eine Abholung oder Katzensitting aus.';
      this.error.set(message);
      throw new Error(message);
    }
    if (catSitting && shift.type !== 'early') {
      const message =
        'Katzensitting bei Azula ist nur an einem Frühdienst möglich.';
      this.error.set(message);
      throw new Error(message);
    }
    this.pickupSaving.set(true);
    this.error.set('');
    try {
      const saved = await this.pickupRepository.set(
        { date, person, catSitting },
        user.id,
      );
      this.pickupsState.update((pickups) =>
        [...pickups.filter((pickup) => pickup.date !== date), saved].sort(
          (a, b) => a.date.localeCompare(b.date),
        ),
      );
      return saved;
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        'Tagesplanung konnte nicht gespeichert werden.',
      );
      this.error.set(message);
      throw new Error(message);
    } finally {
      this.pickupSaving.set(false);
    }
  }

  async removePickup(date: string): Promise<void> {
    this.auth.requireFamily();
    this.pickupSaving.set(true);
    this.error.set('');
    try {
      await this.pickupRepository.remove(date);
      this.pickupsState.update((pickups) =>
        pickups.filter((pickup) => pickup.date !== date),
      );
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        'Tagesplanung konnte nicht entfernt werden.',
      );
      this.error.set(message);
      throw new Error(message);
    } finally {
      this.pickupSaving.set(false);
    }
  }

  async createAppointment(draft: AppointmentDraft): Promise<AppointmentEntry> {
    const user = this.auth.requireAdmin();
    const normalized = normalizeAppointment(draft);
    return this.saveAppointment(() =>
      this.appointmentRepository.create(normalized, user.id),
    );
  }

  async updateAppointment(
    id: string,
    draft: AppointmentDraft,
  ): Promise<AppointmentEntry> {
    this.auth.requireAdmin();
    const normalized = normalizeAppointment(draft);
    return this.saveAppointment(() =>
      this.appointmentRepository.update(id, normalized),
    );
  }

  async deleteAppointment(id: string): Promise<void> {
    this.auth.requireAdmin();
    this.appointmentSaving.set(true);
    this.error.set('');
    try {
      await this.appointmentRepository.delete(id);
      this.appointmentsState.update((appointments) =>
        appointments.filter((appointment) => appointment.id !== id),
      );
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        'Termin konnte nicht gelöscht werden.',
      );
      this.error.set(message);
      throw new Error(message);
    } finally {
      this.appointmentSaving.set(false);
    }
  }

  private async save(
    operation: () => Promise<ShiftEntry>,
  ): Promise<ShiftEntry> {
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await operation();
      this.entriesState.update((entries) =>
        [
          ...entries.filter(
            (entry) => entry.id !== saved.id && entry.date !== saved.date,
          ),
          saved,
        ].sort((a, b) => a.date.localeCompare(b.date)),
      );
      return saved;
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        'Schicht konnte nicht gespeichert werden.',
      );
      this.error.set(message);
      throw new Error(message);
    } finally {
      this.saving.set(false);
    }
  }

  private async saveAppointment(
    operation: () => Promise<AppointmentEntry>,
  ): Promise<AppointmentEntry> {
    this.appointmentSaving.set(true);
    this.error.set('');
    try {
      const saved = await operation();
      this.appointmentsState.update((appointments) =>
        [
          ...appointments.filter((appointment) => appointment.id !== saved.id),
          saved,
        ].sort((a, b) => a.startAt.localeCompare(b.startAt)),
      );
      return saved;
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        'Termin konnte nicht gespeichert werden.',
      );
      this.error.set(message);
      throw new Error(message);
    } finally {
      this.appointmentSaving.set(false);
    }
  }
}

export interface CalendarAuthorizer {
  requireAdmin(): { id: string };
  requireFamily(): { id: string };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function normalizeAppointment(draft: AppointmentDraft): AppointmentDraft {
  const title = draft.title.trim();
  const start = new Date(draft.startAt);
  const end = new Date(draft.endAt);
  if (!title) throw new Error('Bitte gib einen Titel für den Termin ein.');
  if (title.length > 120)
    throw new Error('Der Termintitel darf höchstens 120 Zeichen lang sein.');
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error(
      'Bitte gib einen gültigen Beginn und ein gültiges Ende ein.',
    );
  }
  if (end <= start)
    throw new Error('Das Terminende muss nach dem Beginn liegen.');
  return { title, startAt: start.toISOString(), endAt: end.toISOString() };
}

function groupAppointmentsByDate(
  appointments: readonly AppointmentEntry[],
): ReadonlyMap<string, AppointmentEntry[]> {
  const grouped = new Map<string, AppointmentEntry[]>();
  for (const appointment of appointments) {
    const start = new Date(appointment.startAt);
    const lastOccupiedMoment = new Date(
      new Date(appointment.endAt).getTime() - 1,
    );
    const cursor = new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate(),
    );
    const lastDate = new Date(
      lastOccupiedMoment.getFullYear(),
      lastOccupiedMoment.getMonth(),
      lastOccupiedMoment.getDate(),
    );
    while (cursor <= lastDate) {
      const date = toLocalIsoDate(cursor);
      grouped.set(date, [...(grouped.get(date) ?? []), appointment]);
      cursor.setDate(cursor.getDate() + 1);
    }
  }
  return grouped;
}
