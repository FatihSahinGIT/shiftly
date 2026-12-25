import { inject, InjectionToken } from '@angular/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from './supabase';

export interface InboxNotification {
  id: number;
  recipient_id: string;
  title: string;
  message: string;
  created_at: string;
  is_read: boolean;
}

export const NOTIFICATION_PAGE_SIZE = 25;

export class NotificationCenterRepository {
  private channelId = 0;

  constructor(private readonly client: SupabaseClient) {}

  async unreadCount(userId: string): Promise<number> {
    const { count, error } = await this.client
      .from('notifications')
      .select('id', { head: true, count: 'exact' })
      .eq('recipient_id', userId)
      .eq('is_read', false);
    if (error) throw error;
    return count ?? 0;
  }

  async list(
    userId: string,
    before?: InboxNotification,
  ): Promise<InboxNotification[]> {
    let query = this.client
      .from('notifications')
      .select('id, recipient_id, title, message, created_at, is_read')
      .eq('recipient_id', userId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(NOTIFICATION_PAGE_SIZE + 1);
    // Use the database timestamp without losing sub-millisecond precision.
    if (before) {
      query = query.or(
        `created_at.lt.${before.created_at},and(created_at.eq.${before.created_at},id.lt.${before.id})`,
      );
    }
    const { data, error } = await query;
    if (error) throw error;
    return data;
  }

  async markRead(userId: string, ids: number[]): Promise<void> {
    if (!ids.length) return;
    const { error } = await this.client
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_id', userId)
      .eq('is_read', false)
      .in('id', ids);
    if (error) throw error;
  }

  watch(
    userId: string,
    connected: () => void,
    change: (item: InboxNotification) => void,
  ): () => void {
    let initial = true;
    const channel = this.client
      .channel(`notifications-${++this.channelId}`, {
        config: { postgres_changes_options: { wait: true } },
      })
      .on<InboxNotification>(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_id=eq.${userId}`,
        },
        (event) => {
          if (event.eventType !== 'DELETE' && event.new.recipient_id === userId)
            change(event.new);
        },
      )
      .subscribe((status) => {
        // Read after subscribing to avoid a gap, also load once if WebSockets fail.
        if (status === 'SUBSCRIBED' || initial) connected();
        initial = false;
      });
    return () => {
      void this.client.removeChannel(channel);
    };
  }
}

export const NOTIFICATION_CENTER_REPOSITORY =
  new InjectionToken<NotificationCenterRepository | null>(
    'SHIFTLY_NOTIFICATION_CENTER_REPOSITORY',
    {
      providedIn: 'root',
      factory: () => {
        const client = inject(SUPABASE_CLIENT);
        return client ? new NotificationCenterRepository(client) : null;
      },
    },
  );
