import type { PickupPerson, ShiftType, UserRole } from './lib/pickup';

export * from './lib/pickup';
export * from './lib/date-utils';

export interface AppUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface ShiftEntry {
  id: string;
  date: string;
  type: ShiftType;
  note?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface ShiftDraft {
  date: string;
  type: ShiftType;
  note?: string;
}

export interface PickupAssignment {
  date: string;
  person: PickupPerson | null;
  catSitting: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface PickupDraft {
  date: string;
  person: PickupPerson | null;
  catSitting: boolean;
}

export interface AppointmentEntry {
  id: string;
  title: string;
  startAt: string;
  endAt: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
}

export interface AppointmentDraft {
  title: string;
  startAt: string;
  endAt: string;
}

export interface RuntimeConfig {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  vapidPublicKey?: string;
}
