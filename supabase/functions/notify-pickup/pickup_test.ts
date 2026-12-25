import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { pickupRepository } from './repository.ts';
import { createHmac } from 'node:crypto';
// @deno-types="npm:@types/web-push@3.6.4"
import { generateVAPIDKeys } from 'web-push';
import { pickupHandler } from './handler.ts';
import {
  type CalendarEvent,
  calendarMessage,
  isCalendarEvent,
  isPickupEvent,
  type PickupEvent,
  pickupMessage,
} from './message.ts';
import { allowedEndpoint, webPushSender } from './push.ts';
import type {
  NotificationRow,
  PickupRepository,
  Recipient,
} from './repository.ts';

const fatih = '00000000-0000-4000-8000-000000000002';
const hatice = '00000000-0000-4000-8000-000000000003';
const event: PickupEvent = {
  event_type: 'pickup.assigned',
  event_id: '00000000-0000-4000-8000-000000000004',
  occurred_at: '2026-12-24T11:00:00+00:00',
  date: '2026-12-24',
  operation: 'INSERT',
  actor_id: fatih,
  person: 'fatih',
  previous_person: null,
};
const secret = 'x'.repeat(64);

function request(data: unknown, key = secret, age = 0): Request {
  const body = JSON.stringify(data);
  const time = String(Math.floor(Date.now() / 1000) - age);
  const signature = createHmac('sha256', key).update(time + '.' + body).digest(
    'hex',
  );
  return new Request('http://localhost', {
    method: 'POST',
    body,
    headers: { 'x-shiftly-timestamp': time, 'x-shiftly-signature': signature },
  });
}

function repository(devices: Recipient[] = []): PickupRepository {
  return {
    currentShift: () => Promise.resolve('late'),
    recipients: () => Promise.resolve(devices),
    saveNotifications: (rows) =>
      Promise.resolve(new Set(rows.map((row) => row.recipient_id))),
    remove: () => Promise.resolve(),
  };
}

Deno.test('personalized pickup messages, day links and replacement tags', () => {
  const admin = pickupMessage(event, 'late', 'admin').notification;
  const viewer = pickupMessage(event, 'early', 'viewer').notification;
  assert.equal(admin.title, 'Deine Abholung steht fest 🚗');
  assert.equal(
    admin.body,
    'Fatih holt dich am 24.12.2026 vom Spätdienst ab.',
  );
  assert.equal(viewer.title, 'Abholung eingetragen 🚗');
  assert.equal(viewer.body, 'Fatih holt Mama am 24.12.2026 vom Frühdienst ab.');
  assert.equal(admin.tag, 'pickup-2026-12-24');
  assert.equal(viewer.tag, admin.tag);
  assert.deepEqual(admin.data.onActionClick.default, {
    operation: 'navigateLastFocusedOrOpen',
    url: '/calendar?date=2026-12-24',
  });
  const changed: PickupEvent = {
    ...event,
    person: 'hatice',
    operation: 'UPDATE',
    previous_person: 'fatih',
    date: '2028-02-29',
  };
  for (
    const [type, name] of [['early', 'Frühdienst'], [
      'night',
      'Nachtdienst',
    ]] as const
  ) {
    assert.equal(
      pickupMessage(changed, type, 'admin').notification.body,
      'Hatice holt dich am 29.02.2028 vom ' + name + ' ab.',
    );
  }
});

Deno.test('only valid explicit assignments, no normalization of impossible dates', () => {
  for (
    const invalid of [
      null,
      {},
      { ...event, date: '2026-02-29' },
      { ...event, date: '2026-13-01' },
      { ...event, person: '__proto__' },
      { ...event, person: null },
      { ...event, actor_id: undefined },
      { ...event, actor_id: null },
      { ...event, event_id: undefined },
      { ...event, occurred_at: 'invalid' },
      { ...event, actor_id: 'fatih' },
      { ...event, previous_person: 'hatice' },
      { ...event, operation: 'DELETE' },
      { ...event, event_type: 'cat_sitting.assigned' },
    ]
  ) {
    assert.equal(isPickupEvent(invalid), false);
  }
  assert.ok(isPickupEvent({ ...event, operation: 'UPDATE' }));
});

Deno.test('rejects unauthenticated, stale and malformed events before any DB access', async () => {
  let queries = 0;
  const handler = pickupHandler(secret, {
    ...repository(),
    currentShift: () => {
      queries++;
      return Promise.resolve(null);
    },
  }, () => Promise.resolve(201));
  assert.equal((await handler(new Request('http://localhost'))).status, 405);
  assert.equal(
    (await handler(new Request('http://localhost', { method: 'POST' }))).status,
    401,
  );
  assert.equal((await handler(request(event, 'invalid'))).status, 401);
  assert.equal(
    (await handler(request({ ...event, actor_id: undefined }))).status,
    400,
  );
  assert.equal((await handler(request(event, secret, 360))).status, 401);
  const tampered = request(event);
  assert.equal(
    (await handler(
      new Request(tampered, {
        body: JSON.stringify({ ...event, actor_id: hatice }),
      }),
    )).status,
    401,
  );
  assert.equal(
    (await handler(request({ ...event, person: null }))).status,
    400,
  );
  assert.equal(
    (await handler(
      request({
        ...event,
        operation: 'UPDATE',
        previous_person: 'fatih',
        cat_sitting: true,
      }),
    )).status,
    204,
  );
  assert.equal(queries, 0);
  assert.equal((await handler(request(event))).status, 204);
  assert.equal(queries, 1);
});

Deno.test('excludes every device of the editing account, even when assigning the other person', async () => {
  const mama = '00000000-0000-4000-8000-000000000001';
  const offline = '00000000-0000-4000-8000-000000000005';
  let saved: NotificationRow[] = [];
  const devices = [
    { owner: mama, id: 'mama' },
    { owner: fatih, id: 'fatih-phone' },
    { owner: fatih, id: 'fatih-tablet' },
    { owner: hatice, id: 'hatice-phone' },
    { owner: hatice, id: 'hatice-tablet' },
  ];
  const client = createClient('https://project.supabase.co', 'local-test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const url = new URL(new Request(input, init).url);
        if (url.pathname.endsWith('/pickup_assignments')) {
          return Promise.resolve(Response.json([{ shifts: { type: 'late' } }]));
        }
        if (url.pathname.endsWith('/notifications')) {
          saved = JSON.parse(String(init?.body));
          return Promise.resolve(Response.json(saved));
        }
        const filter = url.searchParams.get('id');
        return Promise.resolve(Response.json(
          [mama, fatih, hatice, offline].filter((id) => filter !== 'neq.' + id)
            .map((id) => ({
              id,
              role: id === mama ? 'admin' : 'viewer',
              push_subscriptions: devices.filter((d) => d.owner === id).map(
                (d) => ({ id: d.id, subscription: { endpoint: d.id } }),
              ),
            })),
        ));
      },
    },
  });
  const received = new Map<string, string>();
  const handler = pickupHandler(
    secret,
    pickupRepository(client),
    (device, body) => {
      received.set(device.endpoint, JSON.parse(body).notification.body);
      return Promise.resolve(201);
    },
  );
  for (
    const [actor, other] of [[fatih, 'hatice'], [hatice, 'fatih']] as const
  ) {
    for (const person of ['hatice', 'fatih'] as const) {
      received.clear();
      const change = person === 'fatih' ? event : {
        ...event,
        operation: 'UPDATE',
        previous_person: 'fatih',
      };
      const result = await handler(
        request({ ...change, actor_id: actor, person }),
      );
      assert.equal(result.status, 204);
      assert.deepEqual([...received.keys()], [
        'mama',
        other + '-phone',
        other + '-tablet',
      ]);
      assert.equal(saved.length, 3);
      assert.ok(!saved.some((row) => row.recipient_id === actor));
      assert.ok(
        saved.every((row) =>
          row.event_id === event.event_id &&
          row.created_at === event.occurred_at
        ),
      );
      assert.equal(
        saved.find((row) => row.recipient_id === mama)?.message,
        received.get('mama'),
      );
      assert.equal(
        saved.find((row) => row.recipient_id === offline)?.message,
        received.get(other + '-phone'),
      );
      assert.equal(
        saved.find((row) => row.recipient_id === offline)?.title,
        'Abholung eingetragen 🚗',
      );
      const name = person === 'fatih' ? 'Fatih' : 'Hatice';
      assert.equal(
        received.get('mama'),
        `${name} holt dich am 24.12.2026 vom Spätdienst ab.`,
      );
      assert.equal(
        received.get(other + '-phone'),
        `${name} holt Mama am 24.12.2026 vom Spätdienst ab.`,
      );
    }
  }
});

Deno.test('delivers per device, isolates failures, removes only 404/410 and redacts errors', async () => {
  const statuses = [404, 410, 429, 503, 0, 400, 201, 202, 201];
  const devices: Recipient[] = statuses.map((_, i) => ({
    id: String(i),
    role: i === 6 ? 'admin' : 'viewer',
    push_subscriptions: [{
      id: String(i),
      updated_at: 'test',
      subscription: {
        endpoint: 'https://web.push.apple.com/private' + i,
        keys: { auth: 'private', p256dh: 'private' },
      },
    }],
  }));
  const removed: string[] = [];
  const delivered: string[] = [];
  const logs: unknown[] = [];
  const handler = pickupHandler(secret, {
    ...repository(devices),
    remove: (device) => {
      removed.push(device.id);
      return Promise.resolve();
    },
  }, (device, payload) => {
    const n = Number(device.endpoint.at(-1));
    delivered[n] = JSON.parse(payload).notification.body;
    if (!statuses[n]) throw new Error(device.endpoint);
    return Promise.resolve(statuses[n]);
  }, (entry) => logs.push(entry));
  const result = await handler(
    request({ ...event, operation: 'UPDATE', previous_person: 'hatice' }),
  );
  assert.equal(result.status, 204);
  assert.deepEqual(removed, ['0', '1']);
  assert.equal(delivered.length, statuses.length);
  assert.match(delivered[6], /holt dich/);
  assert.equal(delivered[7], delivered[8]);
  assert.match(delivered[8], /holt Mama/);
  assert.equal(logs.length, 4);
  assert.ok(!JSON.stringify(logs).includes('private'));
  assert.ok(JSON.stringify(logs).includes('temporary_push_failure'));
});

Deno.test('allows known push resources only', () => {
  for (
    const url of [
      'https://web.push.apple.com/test',
      'https://fcm.googleapis.com/fcm/send/aaa:bbb',
      'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://wns2-bl2p.notify.windows.com/w/?token=xyz',
    ]
  ) {
    assert.ok(allowedEndpoint(url));
  }
  for (
    const url of [
      'http://web.push.apple.com/a',
      'https://web.push.apple.com.evil.example/a',
      'https://localhost/a',
      'https://169.254.169.254/',
      'https://fcm.googleapis.com/other',
      'https://fcm.googleapis.com:444/fcm/send/x',
      'https://user@web.push.apple.com/a',
      'https://web.push.apple.com/a#x',
      'https://fcm.googleapis.com/fcm/send/../../x',
    ]
  ) {
    assert.equal(allowedEndpoint(url), false);
  }
});

Deno.test('real VAPID and aes128gcm request generation, redirects disabled, no outbound network', async () => {
  let called = 0;
  const send = webPushSender({
    subject: 'mailto:test@example.org',
    ...generateVAPIDKeys(),
  }, (_url, init) => {
    called++;
    assert.equal(init?.redirect, 'error');
    const headers = new Headers(init?.headers);
    assert.match(headers.get('Authorization')!, /^vapid /);
    assert.equal(headers.get('Content-Encoding'), 'aes128gcm');
    assert.ok(init?.body instanceof Uint8Array);
    assert.ok(!new TextDecoder().decode(init.body).includes('private message'));
    return Promise.resolve(new Response(null, { status: 201 }));
  });
  const device = {
    endpoint: 'https://web.push.apple.com/test',
    keys: { auth: 'A'.repeat(22), p256dh: generateVAPIDKeys().publicKey },
  };
  await assert.rejects(
    send({ ...device, endpoint: 'https://127.0.0.1/test' }, 'private message'),
  );
  assert.equal(await send(device, 'private message'), 201);
  assert.equal(called, 1);
});

Deno.test('PostgREST loads the current shift and role, conditional cleanup only targets that device version', async () => {
  const calls: Request[] = [];
  const client = createClient('https://project.supabase.co', 'local-test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const req = new Request(input, init);
        calls.push(req);
        if (req.method === 'DELETE') {
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (req.url.includes('/shifts?')) {
          return Promise.resolve(Response.json([{ type: 'night' }]));
        }
        if (req.url.includes('pickup_assignments')) {
          return Promise.resolve(
            Response.json([{ shifts: { type: 'early' } }]),
          );
        }
        return Promise.resolve(Response.json([{
          id: hatice,
          role: 'viewer',
          push_subscriptions: [{
            id: 'one',
            updated_at: '2026-12-24T11:00:00+00:00',
            subscription: { endpoint: 'https://web.push.apple.com/private' },
          }],
        }]));
      },
    },
  });
  const repository = pickupRepository(client);
  assert.equal(await repository.currentShift(event), 'early');
  const [recipient] = await repository.recipients(event.actor_id);
  assert.equal(recipient.role, 'viewer');
  const [device] = recipient.push_subscriptions;
  await repository.remove(device);
  const [assignment, devices, deletion] = calls.map((r) =>
    new URL(r.url).searchParams
  );
  assert.equal(assignment.get('date'), 'eq.2026-12-24');
  assert.equal(assignment.get('person'), 'eq.fatih');
  assert.equal(devices.get('id'), 'neq.' + event.actor_id);
  assert.ok(devices.get('select')?.includes('push_subscriptions('));
  assert.equal(calls[2].method, 'DELETE');
  assert.equal(
    await repository.currentShift({ ...event, event_type: 'pickup.removed' }),
    'night',
  );
  assert.equal(new URL(calls[3].url).searchParams.get('date'), 'eq.2026-12-24');
  assert.equal(deletion.get('id'), 'eq.one');
  assert.equal(deletion.get('updated_at'), 'eq.' + device.updated_at);
  assert.ok(!calls.some((r) => r.url.includes('private')));
});

Deno.test('duplicate deliveries are skipped and storage errors do not prevent push', async () => {
  const repo = repository([{
    id: hatice,
    role: 'viewer',
    push_subscriptions: [{
      id: 'one',
      updated_at: 'test',
      subscription: { endpoint: 'test', keys: { auth: 'x', p256dh: 'y' } },
    }],
  }]);
  let sent = 0;
  const logs: string[] = [];
  const handler = pickupHandler(secret, repo, () => {
    sent++;
    return Promise.resolve(201);
  }, (entry) => logs.push(entry.reason));
  repo.saveNotifications = () => Promise.resolve(new Set());
  assert.equal((await handler(request(event))).status, 204);
  assert.equal(sent, 0);
  repo.saveNotifications = () => Promise.reject(new Error('private data'));
  assert.equal((await handler(request(event))).status, 204);
  assert.equal(sent, 1);
  assert.deepEqual(logs, ['notification_storage_failed']);
});

const calendarEvent: CalendarEvent = {
  event_id: event.event_id,
  occurred_at: event.occurred_at,
  actor_id: '00000000-0000-4000-8000-000000000001',
  event_type: 'shifts.created',
  count: 3,
  first_date: '2026-12-29',
  last_date: '2027-01-03',
};

Deno.test('calendar summaries use the actual range, singular and same-day wording', () => {
  for (
    const [type, single, plural] of [
      ['shifts.created', 'Dienst', 'Dienste'],
      ['appointments.created', 'Termin', 'Termine'],
    ] as const
  ) {
    const batch = { ...calendarEvent, event_type: type };
    assert.ok(isCalendarEvent(batch));
    const message = calendarMessage(batch).notification;
    assert.equal(
      message.body,
      'Mama hat 3 neue ' + plural +
        ' vom 29.12.2026 bis 03.01.2027 eingetragen!',
    );
    assert.equal(
      message.data.onActionClick.default.url,
      '/calendar?month=2026-12',
    );
    assert.equal(message.data.type, type);
    const one = { ...batch, count: 1, last_date: batch.first_date };
    assert.ok(isCalendarEvent(one));
    assert.equal(
      calendarMessage(one).notification.body,
      'Mama hat einen neuen ' + single + ' am 29.12.2026 eingetragen!',
    );
  }
  assert.equal(
    calendarMessage({
      ...calendarEvent,
      event_type: 'appointments.created',
      last_date: calendarEvent.first_date,
    }).notification.body,
    'Mama hat 3 neue Termine am 29.12.2026 eingetragen!',
  );
});

Deno.test('rejects invalid counts, dates and calendar event types before loading profiles', async () => {
  let queries = 0;
  const handler = pickupHandler(secret, {
    ...repository(),
    recipients: () => {
      queries++;
      return Promise.resolve([]);
    },
  }, () => Promise.resolve(201));
  for (
    const invalid of [
      { count: 0 },
      { count: -1 },
      { count: 1.5 },
      { count: '2' },
      { count: 1 },
      { first_date: '2027-02-29' },
      { last_date: '2025-11-12' },
      { actor_id: null },
      { event_id: undefined },
      { event_type: 'shifts.updated' },
      { event_type: 'appointments.deleted' },
    ]
  ) {
    const response = await handler(request({ ...calendarEvent, ...invalid }));
    assert.equal(response.status, 400);
  }
  assert.equal(queries, 0);
});

Deno.test('calendar saves exclude Mama and deduplicate per profile before push fan-out', async () => {
  const rows: NotificationRow[] = [];
  const devices: string[] = [];
  const repo = repository();
  repo.currentShift = () => {
    throw new Error('unexpected lookup');
  };
  repo.recipients = (excluded) => {
    assert.equal(excluded, calendarEvent.actor_id);
    return Promise.resolve([
      {
        id: fatih,
        role: 'viewer',
        push_subscriptions: ['phone', 'tablet'].map((id) => ({
          id,
          updated_at: 'test',
          subscription: { endpoint: id, keys: { auth: 'x', p256dh: 'y' } },
        })),
      },
      { id: hatice, role: 'viewer', push_subscriptions: [] },
    ]);
  };
  repo.saveNotifications = (batch) => {
    const inserted = batch.filter((row) =>
      !rows.some((old) =>
        old.recipient_id === row.recipient_id && old.event_id === row.event_id
      )
    );
    rows.push(...inserted);
    return Promise.resolve(new Set(inserted.map((row) => row.recipient_id)));
  };
  const handler = pickupHandler(secret, repo, (device, payload) => {
    devices.push(device.endpoint);
    assert.equal(
      JSON.parse(payload).notification.body,
      rows[rows.length - 1].message,
    );
    return Promise.resolve(201);
  });
  for (
    const entry of [calendarEvent, {
      ...calendarEvent,
      event_id: crypto.randomUUID(),
      event_type: 'appointments.created',
    }]
  ) {
    for (let i = 0; i < 2; i++) {
      assert.equal((await handler(request(entry))).status, 204);
    }
  }
  assert.deepEqual(devices, ['phone', 'tablet', 'phone', 'tablet']);
  assert.deepEqual(rows.map((row) => row.recipient_id), [
    fatih,
    hatice,
    fatih,
    hatice,
  ]);
  assert.match(rows[0].message, /3 neue Dienste/);
  assert.match(rows[3].message, /3 neue Termine/);
  repo.saveNotifications = () => Promise.reject(new Error('unavailable'));
  const failed = pickupHandler(secret, repo, () => {
    devices.push('unexpected');
    return Promise.resolve(201);
  }, () => {});
  assert.equal((await failed(request(calendarEvent))).status, 500);
  assert.equal(devices.length, 4);
});

Deno.test('cat sitting and type changes exclude the actor and share one inbox/push text on replay', async () => {
  const repo = repository();
  const messages: string[] = [];
  const delivered: string[] = [];
  const seen = new Set<string>();
  repo.recipients = (excluded) => {
    assert.equal(excluded, fatih);
    return Promise.resolve([{
      id: hatice,
      role: 'viewer',
      push_subscriptions: [{
        id: 'phone',
        updated_at: 'test',
        subscription: { endpoint: 'phone', keys: { auth: 'x', p256dh: 'y' } },
      }],
    }]);
  };
  repo.saveNotifications = ([row]) => {
    if (seen.has(row.event_id)) return Promise.resolve(new Set<string>());
    seen.add(row.event_id);
    messages.push(row.message);
    return Promise.resolve(new Set([row.recipient_id]));
  };
  const handler = pickupHandler(secret, repo, (_, payload) => {
    delivered.push(JSON.parse(payload).notification.body);
    return Promise.resolve(201);
  });
  const changed = {
    ...event,
    event_type: 'shift.changed',
    previous_type: 'night',
    type: 'early',
  };
  for (
    const entry of [changed, {
      ...event,
      event_id: crypto.randomUUID(),
      event_type: 'cat_sitting.assigned',
      name: 'Fatih',
    }]
  ) {
    for (let i = 0; i < 2; i++) {
      assert.equal((await handler(request(entry))).status, 204);
    }
  }
  assert.deepEqual(messages, [
    'Mama hat Nachtdienst mit Frühdienst am 24.12.2026 getauscht!',
    'Fatih geht zu Azula am 24.12.2026!',
  ]);
  assert.deepEqual(delivered, messages);
  for (const type of ['night', 'invalid']) {
    assert.equal((await handler(request({ ...changed, type }))).status, 400);
  }
});

Deno.test('pickup removal reaches Mama and other viewers once, even without an assignment row', async () => {
  const members: Recipient[] = [fatih, hatice, calendarEvent.actor_id].map((
    id,
  ) => ({
    id,
    role: id === calendarEvent.actor_id ? 'admin' : 'viewer',
    push_subscriptions: [{
      id,
      updated_at: 'test',
      subscription: { endpoint: id, keys: { auth: 'x', p256dh: 'y' } },
    }],
  }));
  const repo = repository();
  repo.recipients = (excluded) =>
    Promise.resolve(members.filter((m) => m.id !== excluded));
  const inbox = new Map<string, string>();
  repo.saveNotifications = (rows) => {
    const inserted = new Set<string>();
    for (const row of rows) {
      if (inbox.has(row.recipient_id)) continue;
      inserted.add(row.recipient_id);
      inbox.set(row.recipient_id, row.message);
    }
    return Promise.resolve(inserted);
  };
  const pushes: string[] = [];
  const handler = pickupHandler(secret, repo, (device, payload) => {
    const notice = JSON.parse(payload).notification;
    assert.equal(notice.body, inbox.get(device.endpoint));
    assert.equal(notice.tag, 'pickup-2026-12-24');
    pushes.push(device.endpoint);
    return Promise.resolve(201);
  });
  const removal = { ...event, event_type: 'pickup.removed' };
  assert.equal(
    (await handler(request({ ...removal, person: null }))).status,
    400,
  );
  for (let i = 0; i < 2; i++) {
    assert.equal((await handler(request(removal))).status, 204);
  }
  assert.deepEqual(pushes, [hatice, calendarEvent.actor_id]);
  assert.deepEqual([...inbox.keys()], pushes);
  for (const [id, body] of inbox) {
    assert.equal(
      body,
      'Fatih hat die Zusage zurückgezogen, ' +
        (id === hatice ? 'Mama' : 'dich') +
        ' am 24.12.2026 vom Spätdienst abzuholen.',
    );
  }
});
