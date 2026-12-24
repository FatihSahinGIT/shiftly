import { inject, InjectionToken } from '@angular/core';
import {
  STORAGE,
  StoragePort,
  SUPABASE_CLIENT,
} from '@shiftly/core-data-access';
import {
  PickupAssignment,
  PickupDraft,
  PickupPerson,
} from '@shiftly/shared-models';
import { SupabaseClient } from '@supabase/supabase-js';

export interface PickupRepository {
  list(): Promise<PickupAssignment[]>;
  watchChanges?(refresh: () => void): () => void;
  set(draft: PickupDraft, userId: string): Promise<PickupAssignment>;
  remove(date: string): Promise<boolean>;
}

const PICKUPS_KEY = 'shiftly.demo.pickups.v1';

export class LocalPickupRepository implements PickupRepository {
  constructor(private readonly storage: StoragePort) {}

  async list(): Promise<PickupAssignment[]> {
    const value = this.storage.get(PICKUPS_KEY);
    if (!value) return [];
    try {
      return (JSON.parse(value) as PickupAssignment[])
        .map((pickup) => ({
          ...pickup,
          catSitting: pickup.catSitting ?? false,
        }))
        .sort((a, b) => a.date.localeCompare(b.date));
    } catch {
      this.storage.remove(PICKUPS_KEY);
      return [];
    }
  }

  async set(draft: PickupDraft, userId: string): Promise<PickupAssignment> {
    const pickups = await this.list();
    const assignment: PickupAssignment = {
      ...draft,
      updatedAt: new Date().toISOString(),
      updatedBy: userId,
    };
    this.write([
      ...pickups.filter((pickup) => pickup.date !== draft.date),
      assignment,
    ]);
    return assignment;
  }

  async remove(date: string): Promise<boolean> {
    const pickups = await this.list();
    const remaining = pickups.filter((pickup) => pickup.date !== date);
    this.write(remaining);
    return remaining.length !== pickups.length;
  }

  private write(pickups: PickupAssignment[]): void {
    this.storage.set(
      PICKUPS_KEY,
      JSON.stringify(pickups.sort((a, b) => a.date.localeCompare(b.date))),
    );
  }
}

interface PickupRow {
  date: string;
  person: PickupPerson | null;
  cat_sitting: boolean;
  updated_at: string;
  updated_by: string;
}

const toAssignment = (row: PickupRow): PickupAssignment => ({
  date: row.date,
  person: row.person,
  catSitting: row.cat_sitting,
  updatedAt: row.updated_at,
  updatedBy: row.updated_by,
});

export class SupabasePickupRepository implements PickupRepository {
  private nextChannel = 0;

  constructor(private readonly client: SupabaseClient) {}

  watchChanges(refresh: () => void): () => void {
    let active = true;
    let fallback: number | undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) refresh();
    };
    // A previous subscription may still be leaving during a fast account switch.
    const channel = this.client
      .channel(`calendar-pickups-${++this.nextChannel}`, {
        config: { postgres_changes_options: { wait: true } },
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pickup_assignments' },
        () => refresh(),
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          window.clearInterval(fallback);
          fallback = undefined;
          // Close the gap between the initial load and each (re)connect.
          refresh();
        } else if (fallback === undefined) {
          // Keep the foreground calendar usable on networks blocking WebSockets.
          fallback = window.setInterval(onVisible, 30_000);
        }
      });
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      window.clearInterval(fallback);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', refresh);
      void this.client.removeChannel(channel);
    };
  }

  async list(): Promise<PickupAssignment[]> {
    const { data, error } = await this.client
      .from('pickup_assignments')
      .select('*')
      .order('date');
    if (error) throw new Error(error.message);
    return (data as PickupRow[]).map(toAssignment);
  }

  async set(draft: PickupDraft, userId: string): Promise<PickupAssignment> {
    const { data, error } = await this.client
      .from('pickup_assignments')
      .upsert(
        {
          date: draft.date,
          person: draft.person,
          cat_sitting: draft.catSitting,
          updated_by: userId,
        },
        { onConflict: 'date' },
      )
      .select()
      .single<PickupRow>();
    if (error || !data)
      throw new Error(
        error?.message ?? 'Tagesplanung konnte nicht gespeichert werden.',
      );
    return toAssignment(data);
  }

  async remove(date: string): Promise<boolean> {
    const { data, error } = await this.client
      .from('pickup_assignments')
      .delete()
      .eq('date', date)
      .select('date');
    if (error) throw new Error(error.message);
    return data.length > 0;
  }
}

export const PICKUP_REPOSITORY = new InjectionToken<PickupRepository>(
  'SHIFTLY_PICKUP_REPOSITORY',
  {
    providedIn: 'root',
    factory: () => {
      const client = inject(SUPABASE_CLIENT);
      return client
        ? new SupabasePickupRepository(client)
        : new LocalPickupRepository(inject(STORAGE));
    },
  },
);
