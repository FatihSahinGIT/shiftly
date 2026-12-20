import { MemoryStorageAdapter } from '@shiftly/core-data-access';
import { describe, expect, it } from 'vitest';
import { LocalPickupRepository } from './pickup.repository';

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
