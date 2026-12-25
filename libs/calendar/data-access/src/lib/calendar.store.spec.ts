import { MemoryStorageAdapter } from '@shiftly/core-data-access';
import { PickupAssignment } from '@shiftly/shared-models';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { LocalAppointmentRepository } from './appointment.repository';
import { CalendarStore } from './calendar.store';
import { LocalPickupRepository } from './pickup.repository';
import { LocalShiftRepository } from './shift.repository';

describe('CalendarStore Berechtigungen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-01T10:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sperrt den Vortag ab Berliner Mitternacht einschließlich offener Entwürfe', async () => {
    const storage = new MemoryStorageAdapter();
    const store = new CalendarStore(
      new LocalShiftRepository(storage),
      new LocalPickupRepository(storage),
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: () => ({ id: 'mama' }),
        requireFamily: () => ({ id: 'fatih', username: 'fatih' }),
      },
    );
    vi.setSystemTime(new Date('2026-09-01T21:59:59Z'));
    const date = '2026-09-01';
    const old = await store.create({ date, type: 'early' });
    await store.setPickup(date, 'fatih', true);
    const appointment = await store.createAppointment({
      title: 'Termin',
      startAt: '2026-09-01T21:30Z',
      endAt: '2026-09-01T23:00Z',
    });
    vi.setSystemTime(new Date('2026-09-01T22:00Z'));
    const today = '2026-09-02';
    await expect(
      store.update(old.id, { date: today, type: 'late' }),
    ).rejects.toThrow('Vergangene');
    await expect(store.delete(old.id)).rejects.toThrow('Vergangene');
    await expect(store.removePickup(date)).rejects.toThrow('Vergangene');
    await expect(store.setPickup(date, null, true)).rejects.toThrow(
      'Vergangene',
    );
    await expect(
      store.createShifts([
        { date: today, type: 'late' },
        { date, type: 'early' },
      ]),
    ).rejects.toThrow('Vergangene');
    expect(store.entries()).toHaveLength(1);
    const current = { ...appointment, startAt: '2026-09-01T22:00Z' };
    await expect(
      store.updateAppointment(appointment.id, current),
    ).rejects.toThrow('Vergangene');
    await expect(store.deleteAppointment(appointment.id)).rejects.toThrow(
      'Vergangene',
    );
    await expect(
      store.createAppointments([current, appointment]),
    ).rejects.toThrow('Vergangene');
    await store.create({ date: today, type: 'early' });
    await store.setPickup(today, 'fatih');
    await store.createAppointment(current);
    expect(store.appointments()).toHaveLength(2);
  });
  it('übernimmt vollständige Gruppen und speichert bei einem Konflikt keinen Teil der Gruppe', async () => {
    const storage = new MemoryStorageAdapter();
    const shifts = new LocalShiftRepository(storage);
    const appointments = new LocalAppointmentRepository(storage);
    const store = new CalendarStore(
      shifts,
      new LocalPickupRepository(storage),
      appointments,
      {
        requireAdmin: () => ({ id: 'mama' }),
        requireFamily: vi.fn(),
      },
    );
    const saveShifts = vi.spyOn(shifts, 'createMany');
    const saveAppointments = vi.spyOn(appointments, 'createMany');
    await store.createShifts([
      { date: '2027-01-03', type: 'night' },
      { date: '2026-12-30', type: 'early' },
    ]);
    expect(saveShifts).toHaveBeenCalledOnce();
    expect(store.entries().map((row) => row.date)).toEqual([
      '2026-12-30',
      '2027-01-03',
    ]);
    await expect(
      store.createShifts([
        { date: '2027-01-05', type: 'late' },
        { date: '2027-01-03', type: 'early' },
      ]),
    ).rejects.toThrow('bereits');
    expect(await shifts.list()).toEqual(store.entries());
    expect(store.byDate().get('2027-01-03')?.type).toBe('night');
    expect(store.byDate().has('2027-01-05')).toBe(false);
    const draft = {
      title: 'Termin',
      startAt: '2026-12-20T11:00Z',
      endAt: '2026-12-20T13:00Z',
    };
    await expect(
      store.createAppointments([draft, { ...draft, title: ' ' }]),
    ).rejects.toThrow('Titel');
    expect(saveAppointments).not.toHaveBeenCalled();
    await store.createAppointments([
      draft,
      { ...draft, title: 'Zweiter Termin' },
    ]);
    expect(saveAppointments).toHaveBeenCalledOnce();
    expect(store.appointments()).toHaveLength(2);
    expect(await appointments.list()).toEqual(store.appointments());
  });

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
        requireFamily: () => ({ id: 'family', username: 'fatih' }),
      },
    );
    await expect(
      store.create({ date: '2026-09-20', type: 'night' }),
    ).rejects.toThrow('Nur Administratoren');
    await expect(
      store.createShifts([{ date: '2026-09-20', type: 'night' }]),
    ).rejects.toThrow('Nur Administratoren');
    await expect(
      store.createAppointments([
        {
          title: 'Test',
          startAt: '2026-09-20T09:00Z',
          endAt: '2026-09-20T10:00Z',
        },
      ]),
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
        requireFamily: () => ({ id: 'family', username: 'fatih' }),
      },
    );
    await store.load();
    await expect(store.setPickup('2026-09-20', 'hatice')).rejects.toThrow(
      'eigene Abholung',
    );
    await store.setPickup('2026-09-20', 'fatih');
    expect(store.pickupsByDate().get('2026-09-20')?.person).toBe('fatih');
    await store.removePickup('2026-09-20');
    expect(store.pickups()).toEqual([]);
  });

  it('schützt die Abholung der anderen Person bei Änderungen am Katzensitting', async () => {
    const storage = new MemoryStorageAdapter();
    const shifts = new LocalShiftRepository(storage);
    const pickups = new LocalPickupRepository(storage);
    const date = '2026-09-20';
    await shifts.create({ date, type: 'early' }, 'admin');
    await pickups.set({ date, person: 'fatih', catSitting: false }, 'fatih');
    const store = new CalendarStore(
      shifts,
      pickups,
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: vi.fn(),
        requireFamily: () => ({ id: 'viewer', username: 'hatice' }),
      },
    );
    await store.load();
    await expect(store.removePickup(date)).rejects.toThrow('eigene Abholung');
    await expect(store.setPickup(date, null, true)).rejects.toThrow(
      'eigene Abholung',
    );
    await store.setPickup(date, 'fatih', true);
    expect(store.pickupsByDate().get(date)).toMatchObject({
      person: 'fatih',
      catSitting: true,
    });
    await store.setPickup(date, 'hatice', true);
    expect(store.pickupsByDate().get(date)?.person).toBe('hatice');
  });

  it('aktualisiert den offenen Kalender und ignoriert veraltete Antworten und Änderungen nach der Abmeldung', async () => {
    const storage = new MemoryStorageAdapter();
    const shifts = new LocalShiftRepository(storage);
    const date = '2026-09-20';
    const list = vi
      .fn<() => Promise<PickupAssignment[]>>()
      .mockResolvedValue([]);
    const stop = vi.fn();
    const watchChanges = vi
      .fn<(refresh: () => void) => () => void>()
      .mockReturnValue(stop);
    const store = new CalendarStore(
      shifts,
      { list, watchChanges, set: vi.fn(), remove: vi.fn() },
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: vi.fn(),
        requireFamily: vi.fn(),
      },
    );
    await store.load();
    const unsubscribe = store.watchPickups();
    const refresh = watchChanges.mock.calls[0][0];
    await shifts.create({ date, type: 'early' }, 'admin');
    const row: PickupAssignment = {
      date,
      person: 'fatih',
      catSitting: false,
      updatedAt: '2026-09-18',
      updatedBy: 'viewer',
    };
    let resolve!: (rows: PickupAssignment[]) => void;
    list.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const stale = refresh();
    list.mockResolvedValueOnce([row]);
    await refresh();
    expect(store.byDate().get(date)?.type).toBe('early');
    expect(store.pickupsByDate().get(date)).toEqual(row);
    expect(store.loading()).toBe(false);
    resolve([]);
    await stale;
    expect(store.pickupsByDate().get(date)).toEqual(row);
    await refresh();
    expect(store.pickups()).toEqual([]);
    list.mockResolvedValueOnce([row]);
    const late = refresh();
    unsubscribe();
    await late;
    expect(store.pickups()).toEqual([]);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('übernimmt einen neueren Stand, wenn Realtime vor der Speicherantwort eintrifft', async () => {
    const storage = new MemoryStorageAdapter();
    const shifts = new LocalShiftRepository(storage);
    const date = '2026-09-20';
    await shifts.create({ date, type: 'early' }, 'admin');
    const assigned: PickupAssignment = {
      date,
      person: 'fatih',
      catSitting: false,
      updatedAt: '2026-09-18',
      updatedBy: 'fatih',
    };
    const list = vi
      .fn<() => Promise<PickupAssignment[]>>()
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        { ...assigned, person: 'hatice', updatedBy: 'hatice' },
      ]);
    let refresh!: () => void;
    const store = new CalendarStore(
      shifts,
      {
        list,
        watchChanges: (listener) => {
          refresh = listener;
          return vi.fn();
        },
        set: async () => {
          refresh();
          refresh();
          return assigned;
        },
        remove: vi.fn(),
      },
      new LocalAppointmentRepository(storage),
      {
        requireAdmin: vi.fn(),
        requireFamily: () => ({ id: 'fatih', username: 'fatih' }),
      },
    );
    await store.load();
    const stop = store.watchPickups();
    await store.setPickup(date, 'fatih');
    expect(store.pickupsByDate().get(date)?.person).toBe('hatice');
    expect(list).toHaveBeenCalledTimes(2);
    stop();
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
        requireFamily: () => ({ id: 'family', username: 'hatice' }),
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
        requireFamily: () => ({ id: 'family', username: 'hatice' }),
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
