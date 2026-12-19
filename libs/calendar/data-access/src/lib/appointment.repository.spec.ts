import { MemoryStorageAdapter } from '@shiftly/core-data-access';
import { describe, expect, it } from 'vitest';
import { LocalAppointmentRepository } from './appointment.repository';

describe('LocalAppointmentRepository', () => {
  it('persistiert Termine über Instanzen hinweg', async () => {
    const storage = new MemoryStorageAdapter();
    const repository = new LocalAppointmentRepository(storage);
    await repository.create(
      {
        title: 'Arzttermin',
        startAt: '2026-12-19T09:00:00.000Z',
        endAt: '2026-12-19T10:00:00.000Z',
      },
      'admin',
    );

    const restored = await new LocalAppointmentRepository(storage).list();
    expect(restored).toHaveLength(1);
    expect(restored[0]).toMatchObject({
      title: 'Arzttermin',
      createdBy: 'admin',
    });
  });

  it('aktualisiert und löscht einen Termin', async () => {
    const repository = new LocalAppointmentRepository(
      new MemoryStorageAdapter(),
    );
    const entry = await repository.create(
      {
        title: 'Arzttermin',
        startAt: '2026-12-19T09:00:00.000Z',
        endAt: '2026-12-19T10:00:00.000Z',
      },
      'admin',
    );
    const updated = await repository.update(entry.id, {
      ...entry,
      title: 'Kinderarzt',
    });
    expect(updated.title).toBe('Kinderarzt');
    await repository.delete(entry.id);
    expect(await repository.list()).toEqual([]);
  });
});
