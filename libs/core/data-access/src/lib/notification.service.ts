import { computed, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, fromEvent, timeout } from 'rxjs';
import { NOTIFICATION_REPOSITORY } from './notification.repository';
import { RUNTIME_CONFIG, vapidPublicKey } from './runtime-config';
import { STORAGE } from './storage.port';

const DEVICE = 'shiftly.push.device.v1';
interface DeviceLink {
  userId: string;
  id: string;
}

function needsHomeScreen(): boolean {
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return (
    ios &&
    !(navigator as Navigator & { standalone?: boolean }).standalone &&
    !globalThis.matchMedia?.('(display-mode: standalone)').matches
  );
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly repository = inject(NOTIFICATION_REPOSITORY);
  private readonly storage = inject(STORAGE);
  private readonly push = inject(SwPush, { optional: true });
  private readonly key = vapidPublicKey(inject(RUNTIME_CONFIG));
  private userId: string | null = null;
  private pending = Promise.resolve();

  readonly demo = !this.repository;
  readonly installRequired = !this.demo && needsHomeScreen();
  readonly supported = !!(
    this.push?.isEnabled &&
    globalThis.isSecureContext &&
    globalThis.Notification &&
    globalThis.PushManager &&
    !this.installRequired
  );
  readonly available = !this.demo && this.supported && !!this.key;
  readonly permission = signal<NotificationPermission>('default');
  readonly enabled = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly status = computed(() => {
    if (this.busy()) return 'Wird geprüft …';
    if (this.permission() === 'denied') return 'Durch Browser blockiert';
    if (this.enabled()) return 'Aktiviert';
    return this.available ? 'Deaktiviert' : 'Nicht verfügbar';
  });

  constructor() {
    if (!this.supported || this.demo) return;
    this.push?.pushSubscriptionChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        // Read the live subscription, including rotations missed while the app was closed.
        void this.initialize(this.userId);
      });
    fromEvent(document, 'visibilitychange')
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (
          !document.hidden &&
          this.userId &&
          !this.busy() &&
          (this.permission() !== Notification.permission ||
            this.enabled() !== (this.device()?.userId === this.userId))
        ) {
          void this.initialize(this.userId);
        }
      });
  }

  initialize(userId: string | null): Promise<void> {
    const repository = this.repository;
    if (!repository) return Promise.resolve();
    return this.run(async () => {
      this.userId = userId;
      this.enabled.set(false);
      const link = this.device();
      if (!this.supported) {
        this.enabled.set(!!link && link.userId === userId);
        return;
      }
      this.permission.set(Notification.permission);
      if (!link && (!this.key || Notification.permission !== 'granted')) return;
      const sub = await this.subscription();
      if (!userId || (link && link.userId !== userId)) {
        // A previous session may already have expired. Its RLS rows are inaccessible.
        if (sub) await this.unsubscribe(sub);
        this.storage.remove(DEVICE);
        return;
      }
      if (
        !sub ||
        Notification.permission !== 'granted' ||
        !this.matchesKey(sub)
      ) {
        if (sub) await this.unsubscribe(sub);
        if (link) await this.remove(link);
        return;
      }
      // Never associate an unknown browser subscription with a different account.
      if (!link) {
        const id = await repository.find(userId, sub.endpoint);
        if (!id) {
          await this.unsubscribe(sub);
          return;
        }
        this.storage.set(DEVICE, JSON.stringify({ userId, id }));
      }
      this.enabled.set(true);
      await this.register(userId, sub, link);
    });
  }

  enableNotifications(): Promise<void> {
    const userId = this.userId;
    const push = this.push;
    const key = this.key;
    if (
      !userId ||
      !push ||
      !key ||
      !this.available ||
      this.busy() ||
      this.enabled() ||
      Notification.permission === 'denied'
    )
      return Promise.resolve();

    // Safari requires the permission prompt directly inside the user gesture.
    let permission: Promise<NotificationPermission>;
    try {
      permission =
        Notification.permission === 'default'
          ? Notification.requestPermission()
          : Promise.resolve(Notification.permission);
    } catch {
      this.error.set('Der Browser konnte die Berechtigung nicht abfragen.');
      return Promise.resolve();
    }
    return this.run(async () => {
      const result = await permission;
      this.permission.set(result);
      if (result !== 'granted') {
        this.error.set(
          'Bitte erlaube Mitteilungen in den Browser-Einstellungen.',
        );
        return;
      }
      // A stalled worker must not leave the toggle waiting for a controller forever.
      const current = await this.subscription();
      if (current && !this.matchesKey(current)) await this.unsubscribe(current);
      const sub =
        current && this.matchesKey(current)
          ? current
          : await push.requestSubscription({ serverPublicKey: key });
      try {
        await this.register(userId, sub, this.device());
        this.enabled.set(true);
      } catch {
        // A failed request may nevertheless have reached the server.
        this.enabled.set(true);
        await this.unsubscribe(sub);
        this.enabled.set(false);
        this.error.set(
          'Aktivierung fehlgeschlagen. Prüfe deine Verbindung und versuche es erneut.',
        );
      }
    });
  }

  disableNotifications(): Promise<void> {
    return this.run(() => this.detach());
  }

  async beforeLogout(): Promise<void> {
    if (this.demo) return;
    let detached = false;
    await this.run(async () => {
      await this.detach();
      this.userId = null;
      detached = true;
    });
    if (!detached)
      throw new Error(
        'Push konnte nicht sicher deaktiviert werden. Bitte erneut versuchen.',
      );
  }

  private async detach(): Promise<void> {
    const link = this.device();
    if (
      !link &&
      !this.enabled() &&
      (!this.available || Notification.permission !== 'granted')
    )
      return;
    let local = false;
    let remote = false;
    try {
      if (this.supported) {
        const sub = await this.subscription();
        if (sub) await this.unsubscribe(sub);
        local = true;
      }
    } catch {
      // A server-side deletion can still stop delivery.
    }
    if (link && link.userId === this.userId) {
      try {
        await this.remove(link);
        remote = true;
      } catch {
        this.error.set(
          'Lokal deaktiviert. Die Server-Abmeldung wird beim nächsten Start erneut versucht.',
        );
      }
    }
    if (!local && !remote) throw new Error('Gerät noch verbunden.');
    this.enabled.set(false);
  }

  private async register(
    userId: string,
    sub: PushSubscription,
    old: DeviceLink | null,
  ) {
    if (!this.repository) return;
    const id = await this.repository.save(userId, sub.toJSON());
    this.storage.set(DEVICE, JSON.stringify({ userId, id }));
    if (old && old.userId === userId && id !== old.id) await this.remove(old);
  }

  private async remove(link: DeviceLink) {
    if (!this.repository) return;
    await this.repository.remove(link.userId, link.id);
    if (this.device()?.id === link.id) this.storage.remove(DEVICE);
  }

  private device(): DeviceLink | null {
    try {
      const link = JSON.parse(this.storage.get(DEVICE) ?? 'null');
      return typeof link?.id === 'string' && typeof link.userId === 'string'
        ? link
        : null;
    } catch {
      return null;
    }
  }

  private subscription() {
    if (!this.push) throw new Error('Push nicht verfügbar.');
    return firstValueFrom(this.push.subscription.pipe(timeout(5000)));
  }

  private async unsubscribe(sub: PushSubscription) {
    if (!(await sub.unsubscribe()) && (await this.subscription())) {
      throw new Error('Geräteabmeldung fehlgeschlagen.');
    }
  }

  private matchesKey(sub: PushSubscription) {
    const bytes = sub.options.applicationServerKey;
    if (!bytes || !this.key) return true;
    const key = atob(this.key.replace(/-/g, '+').replace(/_/g, '/'));
    return new Uint8Array(bytes).every((byte, i) => byte === key.charCodeAt(i));
  }

  // Serialise rotation, recovery, toggles and logout, including a pending permission prompt.
  private run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    const task = this.pending
      .then(action)
      .catch(() => {
        if (this.supported) this.permission.set(Notification.permission);
        this.error.set(
          'Push-Einstellungen konnten nicht aktualisiert werden. Bitte erneut versuchen.',
        );
      })
      .finally(() => {
        if (this.pending === task) this.busy.set(false);
      });
    this.pending = task;
    return task;
  }
}
