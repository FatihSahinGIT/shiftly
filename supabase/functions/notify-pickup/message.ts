import {
  isCalendarDate,
  PICKUP_PEOPLE,
  type PickupPerson,
  SHIFT_LABELS,
  type ShiftType,
  type UserRole,
} from '../../../libs/shared/models/src/lib/pickup.ts';

export interface PickupEvent {
  event_type: 'pickup.assigned';
  operation: 'INSERT' | 'UPDATE';
  date: string;
  actor_id: string;
  person: PickupPerson;
  previous_person: PickupPerson | null;
}

function isPerson(value: unknown): value is PickupPerson {
  return typeof value === 'string' && Object.hasOwn(PICKUP_PEOPLE, value);
}

export function isPickupEvent(value: unknown): value is PickupEvent {
  if (!value || typeof value !== 'object') return false;
  const event = value as Partial<PickupEvent>;
  return event.event_type === 'pickup.assigned' &&
    isCalendarDate(event.date) && isPerson(event.person) &&
    typeof event.actor_id === 'string' &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(event.actor_id) &&
    (event.operation === 'INSERT' || event.operation === 'UPDATE') &&
    (event.previous_person === null ||
      (event.operation === 'UPDATE' && isPerson(event.previous_person)));
}

export function pickupMessage(
  event: PickupEvent,
  shift: ShiftType,
  role: UserRole,
) {
  const name = PICKUP_PEOPLE[event.person].name;
  const date = event.date.split('-').reverse().join('.');
  return {
    notification: {
      title: role === 'admin'
        ? 'Deine Abholung steht fest 🚗'
        : 'Abholung eingetragen 🚗',
      body: role === 'admin'
        ? `Du wirst von ${name} vom ${SHIFT_LABELS[shift]} am ${date} abgeholt!`
        : `${name} holt Mama am ${date} ab!`,
      icon: '/icons/icon-192x192.png',
      tag: `pickup-${event.date}`,
      data: {
        type: event.event_type,
        date: event.date,
        onActionClick: {
          default: {
            operation: 'navigateLastFocusedOrOpen',
            url: `/calendar?date=${event.date}`,
          },
        },
      },
    },
  };
}
