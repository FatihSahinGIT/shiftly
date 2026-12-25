import {
  isCalendarDate,
  PICKUP_PEOPLE,
  type PickupPerson,
  SHIFT_LABELS,
  type ShiftType,
  type UserRole,
} from '../../../libs/shared/models/src/lib/pickup.ts';

interface EventMetadata {
  event_id: string;
  occurred_at: string;
  actor_id: string;
}

export interface CalendarEvent extends EventMetadata {
  event_type: 'shifts.created' | 'appointments.created';
  count: number;
  first_date: string;
  last_date: string;
}

export type ChangeEvent =
  & EventMetadata
  & { date: string }
  & (
    | { event_type: 'cat_sitting.assigned'; name: string }
    | { event_type: 'shift.changed'; previous_type: ShiftType; type: ShiftType }
  );

export function isChangeEvent(value: unknown): value is ChangeEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Partial<ChangeEvent>;
  if (!validMetadata(event) || !isCalendarDate(event.date)) return false;
  if (event.event_type === 'cat_sitting.assigned') {
    return typeof event.name === 'string' && !!event.name.trim();
  }
  return event.event_type === 'shift.changed' &&
    typeof event.type === 'string' && Object.hasOwn(SHIFT_LABELS, event.type) &&
    typeof event.previous_type === 'string' &&
    Object.hasOwn(SHIFT_LABELS, event.previous_type) &&
    event.type !== event.previous_type;
}

export function changeMessage(event: ChangeEvent) {
  const date = germanDate(event.date);
  const cat = event.event_type === 'cat_sitting.assigned';
  return notification(
    event.event_type,
    event.date,
    cat ? 'Katzensitting' : 'Dienst geändert',
    cat
      ? `${event.name.trim()} geht zu Azula am ${date}!`
      : `Mama hat ${SHIFT_LABELS[event.previous_type]} mit ${
        SHIFT_LABELS[event.type]
      } am ${date} getauscht!`,
    `${event.event_type}-${event.event_id}`,
    `/calendar?date=${event.date}`,
  );
}

export type PickupEvent =
  & EventMetadata
  & { date: string; person: PickupPerson }
  & (
    | { event_type: 'pickup.removed' }
    | {
      event_type: 'pickup.assigned';
      operation: 'INSERT' | 'UPDATE';
      previous_person: PickupPerson | null;
    }
  );

function isUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

function isPerson(value: unknown): value is PickupPerson {
  return typeof value === 'string' && Object.hasOwn(PICKUP_PEOPLE, value);
}

function validMetadata(event: Partial<EventMetadata>): boolean {
  return isUuid(event.actor_id) && isUuid(event.event_id) &&
    typeof event.occurred_at === 'string' &&
    Number.isFinite(Date.parse(event.occurred_at));
}

export function isCalendarEvent(value: unknown): value is CalendarEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Partial<CalendarEvent>;
  return (event.event_type === 'shifts.created' ||
    event.event_type === 'appointments.created') &&
    validMetadata(event) &&
    typeof event.count === 'number' && Number.isSafeInteger(event.count) &&
    event.count > 0 &&
    isCalendarDate(event.first_date) && isCalendarDate(event.last_date) &&
    event.first_date <= event.last_date &&
    (event.count !== 1 || event.first_date === event.last_date);
}

export function isPickupEvent(value: unknown): value is PickupEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Partial<PickupEvent>;
  if (
    !isCalendarDate(event.date) || !isPerson(event.person) ||
    !validMetadata(event)
  ) return false;
  if (event.event_type === 'pickup.removed') return true;
  return event.event_type === 'pickup.assigned' &&
    (event.operation === 'INSERT' || event.operation === 'UPDATE') &&
    (event.previous_person === null ||
      (event.operation === 'UPDATE' && isPerson(event.previous_person)));
}

function germanDate(date: string): string {
  return date.split('-').reverse().join('.');
}

export function calendarMessage(event: CalendarEvent) {
  const shifts = event.event_type === 'shifts.created';
  const singular = shifts ? 'Dienst' : 'Termin';
  const plural = shifts ? 'Dienste' : 'Termine';
  const entries = event.count === 1
    ? `einen neuen ${singular}`
    : `${event.count} neue ${plural}`;
  const first = germanDate(event.first_date);
  const period = event.first_date === event.last_date
    ? `am ${first}`
    : `vom ${first} bis ${germanDate(event.last_date)}`;
  return notification(
    event.event_type,
    event.first_date,
    event.count === 1 ? `Neuer ${singular}` : `Neue ${plural}`,
    `Mama hat ${entries} ${period} eingetragen!`,
    `${event.event_type}-${event.event_id}`,
    `/calendar?month=${event.first_date.slice(0, 7)}`,
  );
}

export function pickupMessage(
  event: PickupEvent,
  shift: ShiftType,
  role: UserRole,
) {
  const name = PICKUP_PEOPLE[event.person].name;
  const date = germanDate(event.date);
  const target = role === 'admin' ? 'dich' : 'Mama';
  const when = `am ${date} vom ${SHIFT_LABELS[shift]}`;
  const removed = event.event_type === 'pickup.removed';
  return notification(
    event.event_type,
    event.date,
    removed
      ? 'Abholung zurückgezogen'
      : role === 'admin'
      ? 'Deine Abholung steht fest 🚗'
      : 'Abholung eingetragen 🚗',
    removed
      ? `${name} hat die Zusage zurückgezogen, ${target} ${when} abzuholen.`
      : `${name} holt ${target} ${when} ab.`,
    `pickup-${event.date}`,
    `/calendar?date=${event.date}`,
  );
}

function notification(
  type: (PickupEvent | CalendarEvent | ChangeEvent)['event_type'],
  date: string,
  title: string,
  body: string,
  tag: string,
  url: string,
) {
  return {
    notification: {
      title,
      body,
      icon: '/icons/icon-192x192.png',
      tag,
      data: {
        type,
        date,
        onActionClick: {
          default: {
            operation: 'navigateLastFocusedOrOpen',
            url,
          },
        },
      },
    },
  };
}
