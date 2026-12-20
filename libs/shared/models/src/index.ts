export type UserRole = 'admin' | 'viewer';
export type ShiftType = 'early' | 'late' | 'night';
export type PickupPerson = 'fatih' | 'hatice';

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
}

export const SHIFT_LABELS: Readonly<Record<ShiftType, string>> = {
  early: 'Frühdienst',
  late: 'Spätdienst',
  night: 'Nachtdienst',
};

export const PICKUP_PEOPLE: Readonly<
  Record<PickupPerson, { name: string; initial: string }>
> = {
  fatih: { name: 'Fatih', initial: 'F' },
  hatice: { name: 'Hatice', initial: 'H' },
};

export * from './lib/date-utils';
