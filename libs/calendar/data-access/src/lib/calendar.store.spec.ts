import { MemoryStorageAdapter } from '@shiftly/core-data-access';
import { describe, expect, it } from 'vitest';
import { CalendarStore } from './calendar.store';
import { LocalPickupRepository } from './pickup.repository';
import { LocalShiftRepository } from './shift.repository';

describe('CalendarStore Berechtigungen', () => {
  it('erlaubt dem Admin CRUD', async () => {
    const storage = new MemoryStorageAdapter();
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      {
        requireAdmin: () => ({ id: 'admin' }),
        requireFamily: () => {
          throw new Error('Nur Familienkonten dürfen die Abholung festlegen.');
        },
      },
    );
    const created = await store.create({ date: '2026-09-20', type: 'early' });
    const updated = await store.update(created.id, {
      date: created.date,
      type: 'late',
      note: 'Geändert',
    });
    expect(updated.type).toBe('late');
    await store.delete(created.id);
    expect(store.entries()).toEqual([]);
  });

  it('erlaubt einem Viewer keine Schreiboperation', async () => {
    const storage = new MemoryStorageAdapter();
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      {
        requireAdmin: () => {
          throw new Error('Nur Administratoren dürfen Schichten verändern.');
        },
        requireFamily: () => ({ id: 'family' }),
      },
    );
    await expect(
      store.create({ date: '2026-09-20', type: 'night' }),
    ).rejects.toThrow('Nur Administratoren');
  });

  it('erlaubt einem Familienkonto die Abholung festzulegen und zu entfernen', async () => {
    const storage = new MemoryStorageAdapter();
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      {
        requireAdmin: () => {
          throw new Error('Nur Administratoren dürfen Schichten verändern.');
        },
        requireFamily: () => ({ id: 'family' }),
      },
    );
    await store.setPickup('2026-09-20', 'fatih');
    expect(store.pickupsByDate().get('2026-09-20')?.person).toBe('fatih');
    await store.removePickup('2026-09-20');
    expect(store.pickups()).toEqual([]);
  });
});
