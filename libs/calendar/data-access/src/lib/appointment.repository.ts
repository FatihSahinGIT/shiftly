import { inject, InjectionToken } from '@angular/core';
import {
  STORAGE,
  StoragePort,
  SUPABASE_CLIENT,
} from '@shiftly/core-data-access';
import { AppointmentDraft, AppointmentEntry } from '@shiftly/shared-models';
import { SupabaseClient } from '@supabase/supabase-js';

export interface AppointmentRepository {
  list(): Promise<AppointmentEntry[]>;
  create(draft: AppointmentDraft, userId: string): Promise<AppointmentEntry>;
  createMany(
    drafts: AppointmentDraft[],
    userId: string,
  ): Promise<AppointmentEntry[]>;
  update(id: string, draft: AppointmentDraft): Promise<AppointmentEntry>;
  delete(id: string): Promise<void>;
}

const APPOINTMENTS_KEY = 'shiftly.demo.appointments.v1';

export class LocalAppointmentRepository implements AppointmentRepository {
  constructor(private readonly storage: StoragePort) {}

  async list(): Promise<AppointmentEntry[]> {
    const value = this.storage.get(APPOINTMENTS_KEY);
    if (!value) return [];
    try {
      return (JSON.parse(value) as AppointmentEntry[]).sort((a, b) =>
        a.startAt.localeCompare(b.startAt),
      );
    } catch {
      this.storage.remove(APPOINTMENTS_KEY);
      return [];
    }
  }

  async create(
    draft: AppointmentDraft,
    userId: string,
  ): Promise<AppointmentEntry> {
    return (await this.createMany([draft], userId))[0];
  }

  async createMany(
    drafts: AppointmentDraft[],
    userId: string,
  ): Promise<AppointmentEntry[]> {
    const now = new Date().toISOString();
    const entries = drafts.map((draft) => ({
      id: createId(),
      ...draft,
      createdAt: now,
      updatedAt: now,
      createdBy: userId,
    }));
    this.write([...(await this.list()), ...entries]);
    return entries;
  }

  async update(id: string, draft: AppointmentDraft): Promise<AppointmentEntry> {
    const appointments = await this.list();
    const current = appointments.find((appointment) => appointment.id === id);
    if (!current) throw new Error('Der Termin wurde nicht gefunden.');
    const updated: AppointmentEntry = {
      ...current,
      ...draft,
      updatedAt: new Date().toISOString(),
    };
    this.write([
      ...appointments.filter((appointment) => appointment.id !== id),
      updated,
    ]);
    return updated;
  }

  async delete(id: string): Promise<void> {
    this.write(
      (await this.list()).filter((appointment) => appointment.id !== id),
    );
  }

  private write(appointments: AppointmentEntry[]): void {
    this.storage.set(
      APPOINTMENTS_KEY,
      JSON.stringify(
        appointments.sort((a, b) => a.startAt.localeCompare(b.startAt)),
      ),
    );
  }
}

interface AppointmentRow {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  created_at: string;
  updated_at: string;
  created_by: string;
}

const toEntry = (row: AppointmentRow): AppointmentEntry => ({
  id: row.id,
  title: row.title,
  startAt: row.start_at,
  endAt: row.end_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  createdBy: row.created_by,
});

export class SupabaseAppointmentRepository implements AppointmentRepository {
  constructor(private readonly client: SupabaseClient) {}

  async list(): Promise<AppointmentEntry[]> {
    const { data, error } = await this.client
      .from('appointments')
      .select('*')
      .order('start_at');
    if (error) throw new Error(error.message);
    return (data as AppointmentRow[]).map(toEntry);
  }

  async create(
    draft: AppointmentDraft,
    userId: string,
  ): Promise<AppointmentEntry> {
    return (await this.createMany([draft], userId))[0];
  }

  async createMany(
    drafts: AppointmentDraft[],
    userId: string,
  ): Promise<AppointmentEntry[]> {
    const { data, error } = await this.client
      .from('appointments')
      .insert(
        drafts.map((draft) => ({
          title: draft.title,
          start_at: draft.startAt,
          end_at: draft.endAt,
          created_by: userId,
        })),
      )
      .select();
    if (error) throw new Error(error.message);
    return (data as AppointmentRow[]).map(toEntry);
  }

  async update(id: string, draft: AppointmentDraft): Promise<AppointmentEntry> {
    const { data, error } = await this.client
      .from('appointments')
      .update({
        title: draft.title,
        start_at: draft.startAt,
        end_at: draft.endAt,
      })
      .eq('id', id)
      .select()
      .single<AppointmentRow>();
    if (error || !data)
      throw new Error(
        error?.message ?? 'Termin konnte nicht aktualisiert werden.',
      );
    return toEntry(data);
  }

  async delete(id: string): Promise<void> {
    const { error } = await this.client
      .from('appointments')
      .delete()
      .eq('id', id);
    if (error) throw new Error(error.message);
  }
}

export const APPOINTMENT_REPOSITORY = new InjectionToken<AppointmentRepository>(
  'SHIFTLY_APPOINTMENT_REPOSITORY',
  {
    providedIn: 'root',
    factory: () => {
      const client = inject(SUPABASE_CLIENT);
      return client
        ? new SupabaseAppointmentRepository(client)
        : new LocalAppointmentRepository(inject(STORAGE));
    },
  },
);

function createId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `appointment-${Date.now()}-${Math.random().toString(16).slice(2)}`
  );
}
