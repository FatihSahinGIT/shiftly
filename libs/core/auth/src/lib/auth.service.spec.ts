import {
  MemoryStorageAdapter,
  NotificationService,
} from '@shiftly/core-data-access';
import { describe, expect, it, vi } from 'vitest';
import { LocalAuthRepository } from './auth.repository';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  it('meldet den Admin mit Demo-Zugangsdaten an', async () => {
    const service = new AuthService(
      new LocalAuthRepository(new MemoryStorageAdapter()),
    );
    const user = await service.login('mama', 'mama123');
    expect(user.role).toBe('admin');
    expect(service.isAdmin()).toBe(true);
  });

  it('weist falsche Zugangsdaten ab', async () => {
    const service = new AuthService(
      new LocalAuthRepository(new MemoryStorageAdapter()),
    );
    await expect(service.login('mama', 'falsch')).rejects.toThrow(
      'nicht korrekt',
    );
  });

  it('stellt eine lokale Sitzung wieder her', async () => {
    const storage = new MemoryStorageAdapter();
    await new LocalAuthRepository(storage).login('familie', 'familie123');
    const service = new AuthService(new LocalAuthRepository(storage));
    await service.initialize();
    expect(service.currentUser()?.role).toBe('viewer');
  });

  it('verhindert Admin-Funktionen für Viewer', async () => {
    const service = new AuthService(
      new LocalAuthRepository(new MemoryStorageAdapter()),
    );
    await service.login('familie', 'familie123');
    expect(() => service.requireAdmin()).toThrow('Nur Administratoren');
  });

  it('erlaubt Familienfunktionen nur dem Viewer', async () => {
    const family = new AuthService(
      new LocalAuthRepository(new MemoryStorageAdapter()),
    );
    await family.login('familie', 'familie123');
    expect(family.requireFamily().id).toBe('demo-familie');

    const admin = new AuthService(
      new LocalAuthRepository(new MemoryStorageAdapter()),
    );
    await admin.login('mama', 'mama123');
    expect(() => admin.requireFamily()).toThrow('Nur Familienkonten');
  });

  it('trennt das Gerät vor dem Abmelden und beim direkten Kontowechsel', async () => {
    const repository = new LocalAuthRepository(new MemoryStorageAdapter());
    const logout = vi.spyOn(repository, 'logout');
    const login = vi.spyOn(repository, 'login');
    const push = { initialize: vi.fn(), beforeLogout: vi.fn() };
    const auth = new AuthService(
      repository,
      push as unknown as NotificationService,
    );
    await auth.login('familie', 'familie123');
    await auth.login('mama', 'mama123');
    expect(push.beforeLogout.mock.invocationCallOrder[0]).toBeLessThan(
      login.mock.invocationCallOrder[1],
    );
    expect(push.initialize).toHaveBeenLastCalledWith('demo-mama');
    await auth.logout();
    expect(push.beforeLogout.mock.invocationCallOrder[1]).toBeLessThan(
      logout.mock.invocationCallOrder[0],
    );
    expect(auth.currentUser()).toBeNull();
  });
});
