import { createClient } from '@supabase/supabase-js';
import { pickupHandler } from './handler.ts';
import { webPushSender } from './push.ts';
import { pickupRepository } from './repository.ts';

function required(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
}

const client = createClient(
  required('SUPABASE_URL'),
  required('SUPABASE_SERVICE_ROLE_KEY'),
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
);

Deno.serve(pickupHandler(
  required('PICKUP_WEBHOOK_SECRET'),
  pickupRepository(client),
  webPushSender({
    publicKey: required('VAPID_PUBLIC_KEY'),
    privateKey: required('VAPID_PRIVATE_KEY'),
    subject: required('VAPID_SUBJECT'),
  }),
));
