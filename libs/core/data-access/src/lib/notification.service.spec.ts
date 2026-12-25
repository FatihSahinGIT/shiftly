import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import { BehaviorSubject, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NOTIFICATION_REPOSITORY } from './notification.repository';
import { NotificationService } from './notification.service';
import { RUNTIME_CONFIG } from './runtime-config';
import { MemoryStorageAdapter, STORAGE } from './storage.port';

const key = 'B' + 'A'.repeat(86);

function setup(
  options: {
    permission?: NotificationPermission;
    key?: string;
    demo?: boolean;
    supported?: boolean;
  } = {},
) {
  const browser = {
    permission: options.permission ?? 'granted',
    requestPermission: vi.fn(() => Promise.resolve(browser.permission)),
  };
  vi.stubGlobal('Notification', browser);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('PushManager', class {});
  const subscription = new BehaviorSubject<PushSubscription | null>(null);
  const changes = new Subject<void>();
  function device(endpoint: string) {
    return {
      endpoint,
      options: {},
      toJSON: () => ({ endpoint }),
      unsubscribe: vi.fn(() => {
        subscription.next(null);
        return Promise.resolve(true);
      }),
    } as unknown as PushSubscription;
  }
  const first = device('https://web.push.apple.com/one');
  const second = device('https://web.push.apple.com/two');
  const push = {
    subscription,
    pushSubscriptionChanges: changes,
    isEnabled: options.supported ?? true,
    requestSubscription: vi.fn(() => {
      subscription.next(first);
      return Promise.resolve(first);
    }),
  };
  const repository = {
    save: vi.fn((_user: string, value: PushSubscriptionJSON) =>
      Promise.resolve(value.endpoint === first.endpoint ? 'one' : 'two'),
    ),
    find: vi.fn(() => Promise.resolve(null as string | null)),
    remove: vi.fn(() => Promise.resolve()),
  };
  const storage = new MemoryStorageAdapter();
  TestBed.configureTestingModule({
    providers: [
      { provide: STORAGE, useValue: storage },
      {
        provide: RUNTIME_CONFIG,
        useValue: { vapidPublicKey: options.key ?? key },
      },
      { provide: SwPush, useValue: push },
      {
        provide: NOTIFICATION_REPOSITORY,
        useValue: options.demo ? null : repository,
      },
    ],
  });
  const service = TestBed.inject(NotificationService);
  return {
    service,
    browser,
    repository,
    push,
    first,
    second,
    storage,
    changes,
  };
}

afterEach(() => {
  TestBed.resetTestingModule();
  vi.unstubAllGlobals();
});

describe('NotificationService', () => {
  it('fragt erst bei einem Klick und registriert das Gerät nur einmal', async () => {
    const { service, browser, push, repository, first } = setup({
      permission: 'default',
    });
    await service.initialize('family');
    expect(browser.requestPermission).not.toHaveBeenCalled();
    browser.requestPermission.mockImplementation(() => {
      browser.permission = 'granted';
      return Promise.resolve('granted');
    });
    await Promise.all([
      service.enableNotifications(),
      service.enableNotifications(),
    ]);
    await service.enableNotifications();
    expect(push.requestSubscription).toHaveBeenCalledExactlyOnceWith({
      serverPublicKey: key,
    });
    expect(repository.save).toHaveBeenCalledExactlyOnceWith(
      'family',
      first.toJSON(),
    );
    expect(service.status()).toBe('Aktiviert');
    await service.disableNotifications();
    expect(first.unsubscribe).toHaveBeenCalledOnce();
    expect(repository.remove).toHaveBeenCalledExactlyOnceWith('family', 'one');
    expect(service.status()).toBe('Deaktiviert');
  });

  it('zeigt abgelehnte Berechtigungen ohne Speicherung an', async () => {
    const { service, browser, repository } = setup({ permission: 'default' });
    browser.requestPermission.mockResolvedValue('denied');
    await service.initialize('family');
    await service.enableNotifications();
    expect(service.status()).toBe('Durch Browser blockiert');
    expect(repository.save).not.toHaveBeenCalled();
  });

  it.each([
    { supported: false },
    { demo: true },
    { key: '' },
    { key: 'invalid' },
  ])('bleibt ohne Push-Voraussetzungen inaktiv (%o)', async (options) => {
    const { service, browser, push, repository } = setup(options);
    await service.initialize('family');
    await service.enableNotifications();
    await service.beforeLogout();
    expect(service.status()).toBe('Nicht verfügbar');
    expect(browser.requestPermission).not.toHaveBeenCalled();
    expect(push.requestSubscription).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('stellt nur eigene Geräte wieder her und synchronisiert einen Endpoint-Wechsel', async () => {
    const { service, push, repository, first, second, changes } = setup();
    push.subscription.next(first);
    repository.find.mockResolvedValue('one');
    await service.initialize('family');
    expect(service.enabled()).toBe(true);
    push.subscription.next(second);
    changes.next();
    await vi.waitFor(() => expect(service.busy()).toBe(false));
    expect(repository.save).toHaveBeenLastCalledWith('family', second.toJSON());
    expect(repository.remove).toHaveBeenCalledWith('family', 'one');
    await service.beforeLogout();
    expect(second.unsubscribe).not.toHaveBeenCalled();
    expect(repository.remove).toHaveBeenLastCalledWith('family', 'two');
    expect(service.enabled()).toBe(false);
  });

  it('übernimmt bei einem Kontowechsel keine bestehende Subscription', async () => {
    const { service, repository, first } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    await service.initialize('mama');
    expect(first.unsubscribe).toHaveBeenCalledOnce();
    expect(repository.save).toHaveBeenCalledTimes(1);
    expect(service.enabled()).toBe(false);
  });

  it('deaktiviert eine verwaiste Subscription und fragt nicht neu nach', async () => {
    const { service, push, first } = setup();
    push.subscription.next(first);
    await service.initialize('mama');
    expect(first.unsubscribe).toHaveBeenCalledOnce();
    expect(push.requestSubscription).not.toHaveBeenCalled();
  });

  it('meldet eine fehlgeschlagene Registrierung lokal wieder ab', async () => {
    const { service, repository, first } = setup();
    repository.save.mockRejectedValue(new Error('private endpoint'));
    await service.initialize('family');
    await service.enableNotifications();
    expect(service.enabled()).toBe(false);
    expect(service.error()).toContain('Aktivierung fehlgeschlagen');
    expect(first.unsubscribe).toHaveBeenCalledOnce();
  });

  it('deaktiviert lokal bei Netzausfall und bereinigt beim nächsten Start', async () => {
    const { service, repository } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    repository.remove.mockRejectedValueOnce(new Error());
    await service.disableNotifications();
    expect(service.error()).toContain('Lokal deaktiviert');
    expect(service.enabled()).toBe(false);
    await service.initialize('family');
    expect(repository.remove).toHaveBeenCalledTimes(2);
    expect(service.error()).toBe('');
  });

  it('verhindert einen unsicheren Wechsel, falls beide Abmeldungen scheitern', async () => {
    const { service, repository, first } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    vi.mocked(first.unsubscribe).mockRejectedValue(new Error());
    repository.remove.mockRejectedValue(new Error());
    await expect(service.beforeLogout()).rejects.toThrow('nicht sicher');
    expect(service.enabled()).toBe(true);
  });

  it('wartet bei der Abmeldung auf die laufende Aktivierung', async () => {
    const { service, repository, first } = setup();
    await service.initialize('family');
    await Promise.all([service.enableNotifications(), service.beforeLogout()]);
    expect(first.unsubscribe).not.toHaveBeenCalled();
    expect(repository.remove).toHaveBeenCalledWith('family', 'one');
    expect(service.enabled()).toBe(false);
  });

  it('entfernt die Gerätebindung, wenn die Browser-Berechtigung erlischt', async () => {
    const { service, repository, browser } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    browser.permission = 'denied';
    await service.initialize('family');
    expect(repository.remove).toHaveBeenCalledWith('family', 'one');
    expect(service.status()).toBe('Durch Browser blockiert');
  });
});

describe('Push beim Wiederöffnen', () => {
  it('pausiert die Zustellung und verbindet nach einem Neustart ohne neue Freigabe', async () => {
    const { service, repository, first, push, browser } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    await service.beforeLogout();
    expect(repository.remove).toHaveBeenCalledWith('family', 'one');
    expect(first.unsubscribe).not.toHaveBeenCalled();
    const restarted = TestBed.runInInjectionContext(
      () => new NotificationService(),
    );
    await restarted.initialize(null);
    await restarted.initialize('family');
    expect(restarted.status()).toBe('Aktiviert');
    expect(repository.save).toHaveBeenCalledTimes(2);
    expect(push.requestSubscription).toHaveBeenCalledOnce();
    expect(browser.requestPermission).not.toHaveBeenCalled();
    await restarted.disableNotifications();
    await restarted.beforeLogout();
    await restarted.initialize('family');
    expect(restarted.enabled()).toBe(false);
    expect(push.requestSubscription).toHaveBeenCalledOnce();
  });

  it('merkt die Entscheidung pro Konto auch nach einem Wechsel', async () => {
    const { service, first, repository } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    await service.beforeLogout();
    await service.initialize('mama');
    expect(service.enabled()).toBe(false);
    expect(first.unsubscribe).toHaveBeenCalledOnce();
    expect(repository.save).toHaveBeenCalledTimes(1);
    await service.beforeLogout();
    await service.initialize('family');
    expect(service.enabled()).toBe(true);
    expect(repository.save).toHaveBeenLastCalledWith('family', first.toJSON());
  });

  it('erneuert nach einer lokalen Offline-Abmeldung', async () => {
    const { service, first, repository } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    repository.remove.mockRejectedValueOnce(new Error());
    await service.beforeLogout();
    expect(first.unsubscribe).toHaveBeenCalledOnce();
    await service.initialize('family');
    expect(service.enabled()).toBe(true);
  });

  it('behält eine gültige Bindung über eine fehlende Sitzung hinweg', async () => {
    const { service, first, push } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    await service.initialize(null);
    await service.initialize('family');
    expect(first.unsubscribe).not.toHaveBeenCalled();
    expect(push.requestSubscription).toHaveBeenCalledOnce();
    expect(service.enabled()).toBe(true);
  });

  it('verwendet die aktive Registrierung vor Übernahme der Seite und übersteht Lesefehler', async () => {
    const { service, first, push, repository } = setup();
    const getSubscription = vi.fn().mockResolvedValue(first);
    const original = Object.getOwnPropertyDescriptor(
      navigator,
      'serviceWorker',
    );
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription } }) },
    });
    try {
      repository.find.mockResolvedValue('one');
      await service.initialize('family');
      expect(service.enabled()).toBe(true);
      await service.initialize('family');
      expect(getSubscription).toHaveBeenCalledTimes(2);
      expect(repository.save).toHaveBeenCalledOnce();
      getSubscription.mockRejectedValueOnce(new Error());
      await service.initialize('family');
      expect(service.enabled()).toBe(true);
      expect(push.requestSubscription).not.toHaveBeenCalled();
      expect(first.unsubscribe).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(navigator, 'serviceWorker', original);
      else Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('erneuert bei Rückkehr nur zuvor aktivierte Geräte und respektiert Abmeldungen', async () => {
    const { service, push, second, browser } = setup();
    await service.initialize('family');
    await service.enableNotifications();
    push.subscription.next(null);
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() =>
      expect(push.requestSubscription).toHaveBeenCalledTimes(2),
    );
    await vi.waitFor(() => expect(service.busy()).toBe(false));
    Object.defineProperty(second, 'expirationTime', { value: Date.now() - 1 });
    push.subscription.next(second);
    await service.initialize('family');
    expect(second.unsubscribe).toHaveBeenCalledOnce();
    expect(service.enabled()).toBe(true);
    await service.disableNotifications();
    await service.initialize('family');
    expect(push.requestSubscription).toHaveBeenCalledTimes(3);
    expect(browser.requestPermission).not.toHaveBeenCalled();
    expect(service.enabled()).toBe(false);
  });
});
