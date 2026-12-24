import { isPickupEvent, pickupMessage } from './message.ts';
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
      if (!isPickupEvent(event)) return new Response(null, { status: 400 });
      if (event.previous_person === event.person) {
        return new Response(null, { status: 204 });
      }
      const shift = await repository.currentShift(event);
      if (!shift) return new Response(null, { status: 204 });

      const recipients = await repository.recipients(event.actor_id);
      for (let i = 0; i < recipients.length; i += 8) {
        await Promise.all(
          recipients.slice(i, i + 8).map(async (recipient) => {
            try {
              const message = pickupMessage(
                event,
                shift,
                recipient.profiles.role,
              );
              const status = await send(
                recipient.subscription,
                JSON.stringify(message),
              );
              if (status === 404 || status === 410) {
                await repository.remove(recipient);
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
