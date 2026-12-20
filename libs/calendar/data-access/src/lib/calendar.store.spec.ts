import { MemoryStorageAdapter } from '@shiftly/core-data-access';
import { describe, expect, it } from 'vitest';
import { LocalAppointmentRepository } from './appointment.repository';
import { CalendarStore } from './calendar.store';
import { LocalPickupRepository } from './pickup.repository';
import { LocalShiftRepository } from './shift.repository';

describe('CalendarStore Berechtigungen', () => {
  it('erlaubt dem Admin CRUD', async () => {
    const storage = new MemoryStorageAdapter();
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      new LocalAppointmentRepository(storage),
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
      new LocalAppointmentRepository(storage),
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
    const shifts = new LocalShiftRepository(storage);
    await shifts.create({ date: '2026-09-20', type: 'early' }, 'admin');
    const store = new CalendarStore(
      shifts,
      new LocalPickupRepository(storage),
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: () => {
          throw new Error('Nur Administratoren dürfen Schichten verändern.');
        },
        requireFamily: () => ({ id: 'family' }),
      },
    );
    await store.load();
    await store.setPickup('2026-09-20', 'fatih');
    expect(store.pickupsByDate().get('2026-09-20')?.person).toBe('fatih');
    await store.removePickup('2026-09-20');
    expect(store.pickups()).toEqual([]);
  });

  it('verhindert eine Abholung an einem Tag ohne Dienst', async () => {
    const storage = new MemoryStorageAdapter();
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: () => {
          throw new Error('Nur Administratoren dürfen Schichten verändern.');
        },
        requireFamily: () => ({ id: 'family' }),
      },
    );

    await expect(store.setPickup('2026-09-21', 'hatice')).rejects.toThrow(
      'nur für einen Diensttag',
    );
    expect(store.pickups()).toEqual([]);
  });

  it('erlaubt Katzensitting am Frühdienst unabhängig von der Abholung', async () => {
    const storage = new MemoryStorageAdapter();
    const shifts = new LocalShiftRepository(storage);
    await shifts.create({ date: '2026-09-20', type: 'early' }, 'admin');
    await shifts.create({ date: '2026-09-21', type: 'late' }, 'admin');
    const store = new CalendarStore(
      shifts,
      new LocalPickupRepository(storage),
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: () => {
          throw new Error('Nur Administratoren dürfen Schichten verändern.');
        },
        requireFamily: () => ({ id: 'family' }),
      },
    );
    await store.load();

    await store.setPickup('2026-09-20', null, true);
    expect(store.pickupsByDate().get('2026-09-20')).toMatchObject({
      person: null,
      catSitting: true,
    });

    await store.setPickup('2026-09-20', 'hatice', true);
    expect(store.pickupsByDate().get('2026-09-20')).toMatchObject({
      person: 'hatice',
      catSitting: true,
    });

    await expect(store.setPickup('2026-09-20', null, false)).rejects.toThrow(
      'Abholung oder Katzensitting',
    );
    await expect(store.setPickup('2026-09-21', null, true)).rejects.toThrow(
      'Frühdienst',
    );
  });

  it('erlaubt nur dem Admin gültige Termine zu verwalten', async () => {
    const storage = new MemoryStorageAdapter();
    const appointments = new LocalAppointmentRepository(storage);
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      appointments,
      {
        requireAdmin: () => ({ id: 'admin' }),
        requireFamily: () => {
          throw new Error('Nur Familienkonten dürfen die Abholung festlegen.');
        },
      },
    );

    const created = await store.createAppointment({
      title: 'Arzttermin',
      startAt: '2026-12-19T09:00:00.000Z',
      endAt: '2026-12-19T10:00:00.000Z',
    });
    expect(store.appointmentsByDate().get('2026-12-19')?.[0].title).toBe(
      'Arzttermin',
    );

    await store.updateAppointment(created.id, {
      title: 'Kinderarzt',
      startAt: created.startAt,
      endAt: created.endAt,
    });
    expect(store.appointments()[0].title).toBe('Kinderarzt');

    await store.deleteAppointment(created.id);
    expect(await appointments.list()).toEqual([]);
  });

  it('weist ungültige Zeitspannen für Termine ab', async () => {
    const storage = new MemoryStorageAdapter();
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: () => ({ id: 'admin' }),
        requireFamily: () => {
          throw new Error('Nur Familienkonten dürfen die Abholung festlegen.');
        },
      },
    );

    await expect(
      store.createAppointment({
        title: 'Ungültig',
        startAt: '2026-12-19T10:00:00.000Z',
        endAt: '2026-12-19T09:00:00.000Z',
      }),
    ).rejects.toThrow('nach dem Beginn');
  });
});
