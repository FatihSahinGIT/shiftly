import { computed, Inject, Injectable, signal } from '@angular/core';
import { AuthService } from '@shiftly/core-auth';
import {
  PickupAssignment,
  PickupPerson,
  ShiftDraft,
  ShiftEntry,
} from '@shiftly/shared-models';
import { PICKUP_REPOSITORY, PickupRepository } from './pickup.repository';
import { SHIFT_REPOSITORY, ShiftRepository } from './shift.repository';

@Injectable({ providedIn: 'root' })
export class CalendarStore {
  private readonly entriesState = signal<ShiftEntry[]>([]);
  private readonly pickupsState = signal<PickupAssignment[]>([]);

  constructor(
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(SHIFT_REPOSITORY) private readonly repository: ShiftRepository,
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(PICKUP_REPOSITORY)
    private readonly pickupRepository: PickupRepository,
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(AuthService) private readonly auth: CalendarAuthorizer,
  ) {}

  readonly entries = this.entriesState.asReadonly();
  readonly pickups = this.pickupsState.asReadonly();
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly pickupSaving = signal(false);
  readonly error = signal('');
  readonly byDate = computed(
    () => new Map(this.entriesState().map((entry) => [entry.date, entry])),
  );
  readonly pickupsByDate = computed(
    () => new Map(this.pickupsState().map((pickup) => [pickup.date, pickup])),
  );

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const [entries, pickups] = await Promise.all([
        this.repository.list(),
        this.pickupRepository.list(),
      ]);
      this.entriesState.set(entries);
      this.pickupsState.set(pickups);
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
      await this.repository.delete(id);
      this.entriesState.update((entries) =>
        entries.filter((entry) => entry.id !== id),
      );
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
    person: PickupPerson,
  ): Promise<PickupAssignment> {
    const user = this.auth.requireFamily();
    this.pickupSaving.set(true);
    this.error.set('');
    try {
      const saved = await this.pickupRepository.set({ date, person }, user.id);
      this.pickupsState.update((pickups) =>
        [...pickups.filter((pickup) => pickup.date !== date), saved].sort(
          (a, b) => a.date.localeCompare(b.date),
        ),
      );
      return saved;
    } catch (error: unknown) {
      const message = errorMessage(
        error,
        'Abholung konnte nicht gespeichert werden.',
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
        'Abholung konnte nicht entfernt werden.',
      );
      this.error.set(message);
      throw new Error(message);
    } finally {
      this.pickupSaving.set(false);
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
}

export interface CalendarAuthorizer {
  requireAdmin(): { id: string };
  requireFamily(): { id: string };
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
