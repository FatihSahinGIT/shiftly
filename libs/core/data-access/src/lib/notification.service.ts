import { computed, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom, from, fromEvent, timeout } from 'rxjs';
import { NOTIFICATION_REPOSITORY } from './notification.repository';
import { RUNTIME_CONFIG, vapidPublicKey } from './runtime-config';
import { STORAGE } from './storage.port';

const DEVICE = 'shiftly.push.device.v1';
const preferenceKey = (userId: string) => 'shiftly.push.enabled.v1.' + userId;
interface DeviceLink {
  paused?: boolean;
  userId: string;
  id: string;
  pendingRemoval?: boolean;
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
  private syncedSubscription = '';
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
    const link = this.device();
    if (this.error() && link && !link.pendingRemoval) return 'Status unbekannt';
    return this.available ? 'Deaktiviert' : 'Nicht verfügbar';
  });

  constructor() {
    if (!this.supported || this.demo) return;
    const refresh = () => {
      if (this.userId && !document.hidden && !this.busy()) {
        void this.initialize(this.userId);
      }
    };
    this.push?.pushSubscriptionChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (this.userId && !this.busy()) void this.initialize(this.userId);
      });
    fromEvent(document, 'visibilitychange')
      .pipe(takeUntilDestroyed())
      .subscribe(refresh);
    if (navigator.serviceWorker) {
      fromEvent(navigator.serviceWorker, 'controllerchange')
        .pipe(takeUntilDestroyed())
        .subscribe(refresh);
    }
  }

  initialize(userId: string | null): Promise<void> {
    const repository = this.repository;
    if (!repository) return Promise.resolve();
    return this.run(async () => {
      if (this.userId !== userId) this.enabled.set(false);
      this.userId = userId;
      let link = this.device();
      if (!this.supported || !userId) return;
      this.permission.set(Notification.permission);
      if (link && link.userId !== userId) {
        const previous = await this.subscription();
        if (previous) await this.unsubscribe(previous);
        this.storage.remove(DEVICE);
        link = null;
      }
      if (Notification.permission !== 'granted' || link?.pendingRemoval) {
        this.enabled.set(false);
        this.storage.remove(preferenceKey(userId));
        if (link) await this.detach();
        return;
      }

      let sub = await this.subscription();
      if (sub && !this.valid(sub)) {
        this.enabled.set(false);
        await this.unsubscribe(sub);
        sub = null;
      }
      if (!sub) {
        this.enabled.set(false);
        // Only a previously opted-in device may renew without a user gesture.
        if (
          (!link && !this.storage.get(preferenceKey(userId))) ||
          !this.key ||
          !this.push
        )
          return;
        sub = await this.push.requestSubscription({
          serverPublicKey: this.key,
        });
      } else if (!link) {
        const id = await repository.find(userId, sub.endpoint);
        if (!id) {
          this.enabled.set(false);
          await this.unsubscribe(sub);
          return;
        }
        this.storage.set(DEVICE, JSON.stringify({ userId, id }));
      }
      await this.register(userId, sub, link);
      this.enabled.set(true);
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
      if (current && !this.valid(current)) await this.unsubscribe(current);
      const sub =
        current && this.valid(current)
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
    return this.run(async () => {
      await this.detach();
      if (this.userId) this.storage.remove(preferenceKey(this.userId));
    });
  }

  async beforeLogout(): Promise<void> {
    if (this.demo) return;
    let detached = false;
    await this.run(async () => {
      const link = this.device();
      if (
        link &&
        link.userId === this.userId &&
        !link.pendingRemoval &&
        this.repository
      ) {
        // Pause delivery while signed out. Keep the browser subscription so
        // Safari does not need another user gesture on the next login.
        this.storage.set(preferenceKey(link.userId), '1');
        try {
          await this.repository.remove(link.userId, link.id);
          this.storage.set(DEVICE, JSON.stringify({ ...link, paused: true }));
        } catch {
          // Offline logout must still stop delivery to this browser.
          const sub = await this.subscription();
          if (sub) await this.unsubscribe(sub);
        }
        this.enabled.set(false);
      } else {
        await this.detach();
      }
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
        if (local)
          this.storage.set(
            DEVICE,
            JSON.stringify({ ...link, pendingRemoval: true }),
          );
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
    const subscription = sub.toJSON();
    const snapshot = JSON.stringify(subscription);
    if (
      this.enabled() &&
      old?.userId === userId &&
      snapshot === this.syncedSubscription
    )
      return;
    const id = await this.repository.save(userId, subscription);
    this.syncedSubscription = snapshot;
    this.storage.set(preferenceKey(userId), '1');
    this.storage.set(DEVICE, JSON.stringify({ userId, id }));
    if (old && !old.paused && old.userId === userId && id !== old.id)
      await this.remove(old);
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
    // The active registration can be ready before it controls the current page.
    const ready = navigator.serviceWorker?.ready;
    const current = ready
      ? from(
          ready.then((registration) =>
            registration.pushManager.getSubscription(),
          ),
        )
      : this.push.subscription;
    return firstValueFrom(current.pipe(timeout(15000)));
  }

  private async unsubscribe(sub: PushSubscription) {
    if (!(await sub.unsubscribe()) && (await this.subscription())) {
      throw new Error('Geräteabmeldung fehlgeschlagen.');
    }
  }

  private valid(sub: PushSubscription) {
    if (
      !sub.endpoint ||
      (sub.expirationTime != null && sub.expirationTime <= Date.now())
    )
      return false;
    const bytes = sub.options.applicationServerKey;
    if (!bytes || !this.key) return true;
    const key = atob(this.key.replace(/-/g, '+').replace(/_/g, '/'));
    return (
      bytes.byteLength === key.length &&
      new Uint8Array(bytes).every((byte, i) => byte === key.charCodeAt(i))
    );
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
