import {
  type CalendarEvent,
  calendarMessage,
  type ChangeEvent,
  changeMessage,
  isCalendarEvent,
  isChangeEvent,
  isPickupEvent,
  type PickupEvent,
  pickupMessage,
} from './message.ts';
import type { UserRole } from '../../../libs/shared/models/src/lib/pickup.ts';
import type { Device } from './push.ts';
import type { PickupRepository } from './repository.ts';

const encoder = new TextEncoder();

async function authenticate(
  request: Request,
  secret: string,
): Promise<string | null> {
  const time = request.headers.get('x-shiftly-timestamp') ?? '';
  const signature = request.headers.get('x-shiftly-signature') ?? '';
  if (
    secret.length < 32 || !/^\d{10}$/.test(time) ||
    Math.abs(Date.now() / 1000 - Number(time)) > 300 ||
    !/^[0-9a-f]{64}$/.test(signature)
  ) return null;

  const reader = request.body?.getReader();
  if (!reader) return null;
  let body = '';
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value.length > 1024 || body.length + value.length > 1024) {
      await reader.cancel();
      return null;
    }
    body += decoder.decode(value, { stream: true });
  }
  body += decoder.decode();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const bytes = Uint8Array.from(
    signature.match(/../g)!,
    (pair) => parseInt(pair, 16),
  );
  return await crypto.subtle.verify(
      'HMAC',
      key,
      bytes,
      encoder.encode(time + '.' + body),
    )
    ? body
    : null;
}

async function messageFor(
  event: PickupEvent | CalendarEvent | ChangeEvent,
  repository: PickupRepository,
) {
  if (!isPickupEvent(event)) {
    const message = isChangeEvent(event)
      ? changeMessage(event)
      : calendarMessage(event);
    return () => message;
  }
  if (
    event.event_type === 'pickup.assigned' &&
    event.previous_person === event.person
  ) return null;
  const shift = await repository.currentShift(event);
  return shift ? (role: UserRole) => pickupMessage(event, shift, role) : null;
}

export function pickupHandler(
  secret: string,
  repository: PickupRepository,
  send: (device: Device, message: string) => Promise<number>,
  warn: (entry: { reason: string; status?: number }) => void = console.warn,
) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    try {
      const body = await authenticate(request, secret);
      if (!body) return new Response(null, { status: 401 });
      let event: unknown;
      try {
        event = JSON.parse(body);
      } catch {
        return new Response(null, { status: 400 });
      }
      if (
        !isPickupEvent(event) && !isCalendarEvent(event) &&
        !isChangeEvent(event)
      ) {
        return new Response(null, { status: 400 });
      }
      const makeMessage = await messageFor(event, repository);
      if (!makeMessage) return new Response(null, { status: 204 });

      const recipients = await repository.recipients(event.actor_id);
      if (!recipients.length) return new Response(null, { status: 204 });
      const messages = recipients.map((recipient) => ({
        recipient,
        payload: makeMessage(recipient.role),
      }));
      let inserted: Set<string> | undefined;
      try {
        inserted = await repository.saveNotifications(
          messages.map(({ recipient, payload }) => ({
            recipient_id: recipient.id,
            event_id: event.event_id,
            created_at: event.occurred_at,
            title: payload.notification.title,
            message: payload.notification.body,
          })),
        );
      } catch {
        warn({ reason: 'notification_storage_failed' });
        // Keep pickup delivery best-effort. Calendar summaries require the
        // unique inbox insert before fan-out to avoid sending a replay twice.
        if (event.event_type !== 'pickup.assigned') {
          return new Response(null, { status: 500 });
        }
      }
      const deliveries = messages.flatMap(({ recipient, payload }) => {
        if (inserted && !inserted.has(recipient.id)) return [];
        const message = JSON.stringify(payload);
        return recipient.push_subscriptions.map((device) => ({
          device,
          message,
        }));
      });
      for (let i = 0; i < deliveries.length; i += 8) {
        await Promise.all(
          deliveries.slice(i, i + 8).map(async ({ device, message }) => {
            try {
              const status = await send(device.subscription, message);
              if (status === 404 || status === 410) {
                await repository.remove(device);
              } else if (status === 429 || status >= 500) {
                // Preserve the subscription for the next event. No retry storm.
                warn({ reason: 'temporary_push_failure', status });
              } else if (status < 200 || status >= 300) {
                warn({ reason: 'push_rejected', status });
              }
            } catch {
              warn({ reason: 'device_delivery_or_cleanup_failed' });
            }
          }),
        );
      }
      return new Response(null, { status: 204 });
    } catch {
      warn({ reason: 'pickup_webhook_failed' });
      return new Response(null, { status: 500 });
    }
  };
}
