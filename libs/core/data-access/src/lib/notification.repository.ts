import { inject, InjectionToken } from '@angular/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from './supabase';

export interface NotificationRepository {
  save(userId: string, subscription: PushSubscriptionJSON): Promise<string>;
  find(userId: string, endpoint: string): Promise<string | null>;
  remove(userId: string, id: string): Promise<void>;
}

export class SupabaseNotificationRepository implements NotificationRepository {
  constructor(private readonly client: SupabaseClient) {}

  async save(
    userId: string,
    subscription: PushSubscriptionJSON,
  ): Promise<string> {
    const { data, error } = await this.client
      .from('push_subscriptions')
      .upsert(
        { user_id: userId, endpoint: subscription.endpoint, subscription },
        { onConflict: 'endpoint' },
      )
      .select('id')
      .abortSignal(AbortSignal.timeout(10000))
      .single<{ id: string }>();
    if (error || !data) throw new Error('Registrierung fehlgeschlagen.');
    return data.id;
  }

  async find(userId: string, endpoint: string): Promise<string | null> {
    // Recovery after clearing local state. Keep capability URLs out of HTTP query logs.
    const { data, error } = await this.client
      .from('push_subscriptions')
      .select('id, endpoint')
      .eq('user_id', userId)
      .abortSignal(AbortSignal.timeout(10000));
    if (error) throw new Error('Geräte konnten nicht geladen werden.');
    return data.find((row) => row.endpoint === endpoint)?.id ?? null;
  }

  async remove(userId: string, id: string): Promise<void> {
    const { error } = await this.client
      .from('push_subscriptions')
      .delete()
      .eq('user_id', userId)
      .eq('id', id)
      .abortSignal(AbortSignal.timeout(10000));
    if (error) throw new Error('Abmeldung des Geräts fehlgeschlagen.');
  }
}

export const NOTIFICATION_REPOSITORY =
  new InjectionToken<NotificationRepository | null>(
    'SHIFTLY_NOTIFICATION_REPOSITORY',
    {
      providedIn: 'root',
      factory: () => {
        const client = inject(SUPABASE_CLIENT);
        return client ? new SupabaseNotificationRepository(client) : null;
      },
    },
  );
