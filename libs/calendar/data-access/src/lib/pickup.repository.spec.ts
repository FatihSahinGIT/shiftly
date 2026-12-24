import { MemoryStorageAdapter } from '@shiftly/core-data-access';
import { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import {
  LocalPickupRepository,
  SupabasePickupRepository,
} from './pickup.repository';

it('synchronisiert alle Abholänderungen, Neuverbindungen und die Rückkehr zur App', () => {
  const channel = {
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
  };
  const client = {
    channel: vi.fn().mockReturnValue(channel),
    removeChannel: vi.fn(),
  };
  const repository = new SupabasePickupRepository(
    client as unknown as SupabaseClient,
  );
  const refresh = vi.fn();
  const stop = repository.watchChanges(refresh);
  expect(channel.on).toHaveBeenCalledWith(
    'postgres_changes',
    {
      event: '*',
      schema: 'public',
      table: 'pickup_assignments',
    },
    expect.any(Function),
  );
  const status = channel.subscribe.mock.calls[0][0];
  status('SUBSCRIBED');
  channel.on.mock.calls[0][2]();
  vi.useFakeTimers();
  try {
    status('CHANNEL_ERROR');
    status('TIMED_OUT');
    vi.advanceTimersByTime(30_000);
    expect(refresh).toHaveBeenCalledTimes(3);
    status('SUBSCRIBED');
    vi.advanceTimersByTime(30_000);
    expect(refresh).toHaveBeenCalledTimes(4);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(6);
    status('CHANNEL_ERROR');
    stop();
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
    status('CLOSED');
    vi.advanceTimersByTime(30_000);
    window.dispatchEvent(new Event('online'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(refresh).toHaveBeenCalledTimes(6);
  } finally {
    vi.useRealTimers();
  }
});

describe('LocalPickupRepository', () => {
  it('speichert pro Tag genau eine Abholung', async () => {
    const storage = new MemoryStorageAdapter();
    const repository = new LocalPickupRepository(storage);
    await repository.set(
      { date: '2026-12-19', person: 'fatih', catSitting: true },
      'family',
    );
    await repository.set(
      { date: '2026-12-19', person: 'hatice', catSitting: false },
      'family',
    );
    const pickups = await new LocalPickupRepository(storage).list();
    expect(pickups).toHaveLength(1);
    expect(pickups[0]).toMatchObject({
      date: '2026-12-19',
      person: 'hatice',
      catSitting: false,
      updatedBy: 'family',
    });
  });

  it('entfernt eine Abholung', async () => {
    const repository = new LocalPickupRepository(new MemoryStorageAdapter());
    await repository.set(
      { date: '2026-12-19', person: 'fatih', catSitting: false },
      'family',
    );
    await repository.remove('2026-12-19');
    expect(await repository.list()).toEqual([]);
  });

  it('speichert Katzensitting ohne Abholung', async () => {
    const repository = new LocalPickupRepository(new MemoryStorageAdapter());
    await repository.set(
      { date: '2026-12-19', person: null, catSitting: true },
      'family',
    );

    expect(await repository.list()).toEqual([
      expect.objectContaining({
        date: '2026-12-19',
        person: null,
        catSitting: true,
      }),
    ]);
  });
});
