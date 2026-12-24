// @deno-types="npm:@types/web-push@3.6.4"
import {
  generateRequestDetails,
  type PushSubscription,
  type VapidKeys,
} from 'web-push';

// Match complete HTTPS origins and known push resource paths. Reject credentials,
// nonstandard ports, escapes in the authority and other services on shared hosts.
export function allowedEndpoint(value: string): boolean {
  if (
    typeof value !== 'string' || value.length > 2048 ||
    !/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_./~:?&=%+-]+$/.test(value)
  ) return false;
  const url = new URL(value);
  if (url.href !== value) return false;
  switch (url.hostname) {
    case 'fcm.googleapis.com':
      return /^\/(fcm|wp)\/send\/.+/.test(url.pathname);
    case 'updates.push.services.mozilla.com':
      return /^\/wpush\/v\d+\/.+/.test(url.pathname);
    case 'web.push.apple.com':
      return url.pathname.length > 1;
    default:
      return /^[a-z0-9-]+\.notify\.windows\.com$/.test(url.hostname) &&
        url.pathname === '/w/' && url.searchParams.has('token');
  }
}

export type Device = PushSubscription;

export function webPushSender(
  vapidDetails: VapidKeys & { subject: string },
  transport = fetch,
) {
  return async (device: Device, message: string): Promise<number> => {
    if (!allowedEndpoint(device.endpoint)) throw new Error('Rejected endpoint');
    const request = generateRequestDetails(device, message, {
      vapidDetails,
      TTL: 3600,
      contentEncoding: 'aes128gcm',
    });
    if (!request.body) throw new Error('Missing encrypted body');
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (name.toLowerCase() !== 'content-length') {
        headers.set(name, String(value));
      }
    }
    const response = await transport(device.endpoint, {
      method: 'POST',
      headers,
      body: new Uint8Array(request.body),
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    await response.body?.cancel();
    return response.status;
  };
}
