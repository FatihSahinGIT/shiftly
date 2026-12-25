import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ShiftType,
  UserRole,
} from '../../../libs/shared/models/src/lib/pickup.ts';
import type { PickupEvent } from './message.ts';
import type { Device } from './push.ts';

export interface Subscription {
  id: string;
  updated_at: string;
  subscription: Device;
}

export interface Recipient {
  id: string;
  role: UserRole;
  push_subscriptions: Subscription[];
}

export interface NotificationRow {
  recipient_id: string;
  event_id: string;
  created_at: string;
  title: string;
  message: string;
}

export interface PickupRepository {
  currentShift(event: PickupEvent): Promise<ShiftType | null>;
  recipients(excludedUserId: string): Promise<Recipient[]>;
  saveNotifications(rows: NotificationRow[]): Promise<Set<string>>;
  remove(device: Subscription): Promise<void>;
}

export function pickupRepository(client: SupabaseClient): PickupRepository {
  return {
    async currentShift(event) {
      if (event.event_type === 'pickup.removed') {
        // The assignment may already be deleted. The shift remains on the calendar.
        const { data, error } = await client.from('shifts').select('type').eq(
          'date',
          event.date,
        ).maybeSingle<{ type: ShiftType }>();
        if (error) throw error;
        return data?.type ?? null;
      }
      // Ignore delayed requests for a replaced or deleted assignment.
      const { data, error } = await client.from('pickup_assignments')
        .select('shifts!inner(type)').eq('date', event.date).eq(
          'person',
          event.person,
        )
        .maybeSingle<{ shifts: { type: ShiftType } }>();
      if (error) throw error;
      return data?.shifts.type ?? null;
    },
    async recipients(excludedUserId) {
      const result: Recipient[] = [];
      let cursor: string | undefined;
      do {
        // A left join includes profiles with no registered devices.
        let query = client.from('profiles')
          .select('id, role, push_subscriptions(id, updated_at, subscription)')
          .neq('id', excludedUserId)
          .order('id').limit(100);
        if (cursor) query = query.gt('id', cursor);
        const { data, error } = await query.returns<Recipient[]>();
        if (error) throw error;
        result.push(...data);
        cursor = data.length === 100 ? data.at(-1)?.id : undefined;
      } while (cursor);
      return result;
    },
    async saveNotifications(rows) {
      const { data, error } = await client.from('notifications')
        .upsert(rows, {
          onConflict: 'recipient_id,event_id',
          ignoreDuplicates: true,
        })
        .select('recipient_id');
      if (error) throw error;
      return new Set(data.map((row) => row.recipient_id));
    },
    async remove({ id, updated_at }) {
      // Never delete a replacement registered while the push was in flight.
      const { error } = await client.from('push_subscriptions').delete()
        .eq('id', id).eq('updated_at', updated_at);
      if (error) throw error;
    },
  };
}
