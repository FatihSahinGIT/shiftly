import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ShiftType,
  UserRole,
} from '../../../libs/shared/models/src/lib/pickup.ts';
import type { PickupEvent } from './message.ts';
import type { Device } from './push.ts';

export interface Recipient {
  id: string;
  updated_at: string;
  subscription: Device;
  profiles: { role: UserRole };
}

export interface PickupRepository {
  currentShift(event: PickupEvent): Promise<ShiftType | null>;
  recipients(excludedUserId: string): Promise<Recipient[]>;
  remove(recipient: Recipient): Promise<void>;
}

export function pickupRepository(client: SupabaseClient): PickupRepository {
  return {
    async currentShift(event) {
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
        let query = client.from('push_subscriptions')
          .select('id, updated_at, subscription, profiles!inner(role)')
          .neq('user_id', excludedUserId)
          .order('id').limit(100);
        if (cursor) query = query.gt('id', cursor);
        const { data, error } = await query.returns<Recipient[]>();
        if (error) throw error;
        result.push(...data);
        cursor = data.length === 100 ? data.at(-1)?.id : undefined;
      } while (cursor);
      return result;
    },
    async remove({ id, updated_at }) {
      // Never delete a replacement registered while the push was in flight.
      const { error } = await client.from('push_subscriptions').delete()
        .eq('id', id).eq('updated_at', updated_at);
      if (error) throw error;
    },
  };
}
