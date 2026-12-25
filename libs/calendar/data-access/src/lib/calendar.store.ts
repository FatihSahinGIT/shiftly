import { computed, Inject, Injectable, signal } from '@angular/core';
import { AuthService } from '@shiftly/core-auth';
import {
  berlinDay,
  AppointmentDraft,
  AppointmentEntry,
  PickupAssignment,
  PickupPerson,
  pickupPersonFor,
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
  private pickupRevision = 0;
  private refreshAfterSave?: () => void;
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

  watchPickups(): () => void {
    let active = true;
    let latest = 0;
    const refresh = async () => {
      if (!active) return;
      const request = ++latest;
      // Realtime can arrive before the write response, including a later
      // takeover on another device. Read once after applying the local result.
      if (this.pickupSaving()) {
        this.refreshAfterSave = refresh;
        return;
      }
      const revision = this.pickupRevision;
      try {
        const pickups = await this.pickupRepository.list();
        if (!active || latest !== request) return;
        // A pickup can belong to a shift created since this calendar opened.
        const shifts = pickups.some(({ date }) => !this.byDate().has(date))
          ? await this.repository.list()
          : null;
        if (!active || latest !== request) return;
        if (revision !== this.pickupRevision) {
          // A local write finished during the read. Fetch a fresh snapshot.
          void refresh();
          return;
        }
        if (shifts) this.entriesState.set(shifts);
        this.pickupsState.set(pickups);
      } catch {
        // Retain the last snapshot while offline. Reconnection triggers a read.
      }
    };
    const unsubscribe = this.pickupRepository.watchChanges?.(refresh);
    return () => {
      active = false;
      if (this.refreshAfterSave === refresh) this.refreshAfterSave = undefined;
      unsubscribe?.();
    };
  }

  private requireEditable(...days: (string | undefined)[]): void {
    const today = berlinDay();
    if (days.some((day) => !day || day < today)) {
      const message = 'Vergangene Tage können nicht mehr geändert werden.';
      this.error.set(message);
      throw new Error(message);
    }
  }

  private appointmentDay(id: string): string | undefined {
    const entry = this.appointments().find((item) => item.id === id);
    return entry && berlinDay(entry.startAt);
  }

  async create(draft: ShiftDraft): Promise<ShiftEntry> {
    const user = this.auth.requireAdmin();
    this.requireEditable(draft.date);
    return this.save(() => this.repository.create(draft, user.id));
  }

  async createShifts(drafts: ShiftDraft[]): Promise<ShiftEntry[]> {
    const user = this.auth.requireAdmin();
    if (!drafts.length) return [];
    this.requireEditable(...drafts.map((row) => row.date));
    return this.save(() => this.repository.createMany(drafts, user.id));
  }

  async update(id: string, draft: ShiftDraft): Promise<ShiftEntry> {
    this.auth.requireAdmin();
    this.requireEditable(
      this.entries().find((row) => row.id === id)?.date,
      draft.date,
    );
    return this.save(() => this.repository.update(id, draft));
  }

  async delete(id: string): Promise<void> {
    this.auth.requireAdmin();
    this.saving.set(true);
    this.error.set('');
    try {
      const deleted = this.entriesState().find((entry) => entry.id === id);
      this.requireEditable(deleted?.date);
      await this.repository.delete(id);
      this.entriesState.update((entries) =>
        entries.filter((entry) => entry.id !== id),
      );
      if (deleted) {
        await this.pickupRepository.remove(deleted.date);
        this.pickupRevision++;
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
    this.requireEditable(date);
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
    this.checkPickupChange(date, person, user.username);
    this.pickupSaving.set(true);
    this.error.set('');
    try {
      const saved = await this.pickupRepository.set(
        { date, person, catSitting },
        user.id,
      );
      this.pickupRevision++;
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
      this.finishPickupSave();
    }
  }

  async removePickup(date: string): Promise<void> {
    const user = this.auth.requireFamily();
    this.requireEditable(date);
    this.checkPickupChange(date, null, user.username);
    this.pickupSaving.set(true);
    this.error.set('');
    try {
      if (!(await this.pickupRepository.remove(date))) {
        throw new Error('Die Tagesplanung wurde bereits geändert.');
      }
      this.pickupRevision++;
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
      this.finishPickupSave();
    }
  }

  private finishPickupSave(): void {
    this.pickupSaving.set(false);
    const refresh = this.refreshAfterSave;
    this.refreshAfterSave = undefined;
    refresh?.();
  }

  private checkPickupChange(
    date: string,
    person: PickupPerson | null,
    username: string,
  ): void {
    const previous = this.pickupsByDate().get(date)?.person ?? null;
    if (
      previous !== person &&
      (person ?? previous) !== pickupPersonFor(username)
    ) {
      const message =
        'Du kannst nur deine eigene Abholung eintragen oder entfernen.';
      this.error.set(message);
      throw new Error(message);
    }
  }

  async createAppointment(draft: AppointmentDraft): Promise<AppointmentEntry> {
    return (await this.createAppointments([draft]))[0];
  }

  async createAppointments(
    drafts: AppointmentDraft[],
  ): Promise<AppointmentEntry[]> {
    const user = this.auth.requireAdmin();
    if (!drafts.length) return [];
    const normalized = drafts.map(normalizeAppointment);
    this.requireEditable(...normalized.map((row) => berlinDay(row.startAt)));
    return this.saveAppointment(() =>
      this.appointmentRepository.createMany(normalized, user.id),
    );
  }

  async updateAppointment(
    id: string,
    draft: AppointmentDraft,
  ): Promise<AppointmentEntry> {
    this.auth.requireAdmin();
    const normalized = normalizeAppointment(draft);
    this.requireEditable(
      this.appointmentDay(id),
      berlinDay(normalized.startAt),
    );
    return this.saveAppointment(() =>
      this.appointmentRepository.update(id, normalized),
    );
  }

  async deleteAppointment(id: string): Promise<void> {
    this.auth.requireAdmin();
    this.appointmentSaving.set(true);
    this.error.set('');
    try {
      this.requireEditable(this.appointmentDay(id));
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

  private async save<T extends ShiftEntry | ShiftEntry[]>(
    operation: () => Promise<T>,
  ): Promise<T> {
    this.saving.set(true);
    this.error.set('');
    try {
      const saved = await operation();
      const batch = Array.isArray(saved) ? saved : [saved];
      const ids = new Set(batch.map((entry) => entry.id));
      const dates = new Set(batch.map((entry) => entry.date));
      this.entriesState.update((entries) =>
        [
          ...entries.filter(
            (entry) => !ids.has(entry.id) && !dates.has(entry.date),
          ),
          ...batch,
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

  private async saveAppointment<
    T extends AppointmentEntry | AppointmentEntry[],
  >(operation: () => Promise<T>): Promise<T> {
    this.appointmentSaving.set(true);
    this.error.set('');
    try {
      const saved = await operation();
      const batch = Array.isArray(saved) ? saved : [saved];
      const ids = new Set(batch.map((entry) => entry.id));
      this.appointmentsState.update((appointments) =>
        [
          ...appointments.filter((appointment) => !ids.has(appointment.id)),
          ...batch,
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
  requireFamily(): { id: string; username: string };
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
