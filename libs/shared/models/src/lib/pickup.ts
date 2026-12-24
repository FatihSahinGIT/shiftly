export type UserRole = 'admin' | 'viewer';
export type ShiftType = 'early' | 'late' | 'night';
export type PickupPerson = 'fatih' | 'hatice';

export function pickupPersonFor(username?: string): PickupPerson | null {
  return username === 'fatih' || username === 'hatice' ? username : null;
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

// Validate a calendar date without converting it to an instant or local timezone.
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day >= 1 && day <= days[month - 1];
}
