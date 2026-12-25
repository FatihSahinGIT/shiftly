import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  ConnectedPosition,
} from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { AuthService } from '@shiftly/core-auth';
import {
  InboxNotification,
  NOTIFICATION_CENTER_REPOSITORY,
  NOTIFICATION_PAGE_SIZE,
} from '@shiftly/core-data-access';

@Component({
  selector: 'shiftly-notification-center',
  imports: [CdkOverlayOrigin, CdkConnectedOverlay, CdkTrapFocus],
  templateUrl: './notification-center.component.html',
  styleUrl: './notification-center.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationCenterComponent {
  private readonly auth = inject(AuthService);
  private readonly repository = inject(NOTIFICATION_CENTER_REPOSITORY);
  private readonly userId = computed(() => this.auth.currentUser()?.id);
  private session = 0;
  private countRequest = 0;
  private revision = 0;
  private loaded = false;
  private readonly marking = new Set<number>();
  private readonly time = new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  readonly open = signal(false);
  readonly unread = signal(0);
  readonly items = signal<InboxNotification[]>([]);
  readonly highlighted = signal(new Set<number>());
  readonly loading = signal(false);
  readonly more = signal(false);
  readonly failure = signal<'load' | 'read' | null>(null);
  readonly positions: ConnectedPosition[] = [
    {
      originX: 'end',
      originY: 'bottom',
      overlayX: 'end',
      overlayY: 'top',
      offsetY: 10,
    },
  ];

  constructor() {
    effect((cleanup) => {
      const user = this.userId();
      const session = ++this.session;
      this.close();
      this.items.set([]);
      this.unread.set(0);
      this.failure.set(null);
      this.loading.set(false);
      this.more.set(false);
      this.loaded = false;
      this.marking.clear();
      const repository = this.repository;
      if (!user || !repository) return;
      const stop = untracked(() =>
        repository.watch(
          user,
          () => {
            if (session !== this.session) return;
            // A reconnect can have missed an entire page of inserts or read receipts.
            this.items.set([]);
            this.more.set(false);
            this.loaded = false;
            void this.refreshCount();
            if (this.open()) void this.load();
          },
          (item) => {
            if (session === this.session) this.onChange(item);
          },
        ),
      );
      cleanup(() => {
        this.session++;
        stop();
      });
    });
  }

  formatTime(value: string): string {
    return this.time.format(new Date(value));
  }

  show(): void {
    this.open.set(true);
    if (!this.loaded) void this.load();
    else void this.markVisible();
  }

  close(): void {
    this.open.set(false);
    this.highlighted.set(new Set());
  }

  retry(): void {
    if (this.failure() === 'read') void this.markVisible();
    else void this.load(this.loaded);
  }

  private async refreshCount(): Promise<void> {
    const user = this.userId();
    if (!user || !this.repository) return;
    const request = ++this.countRequest;
    const session = this.session;
    const revision = this.revision;
    try {
      const count = await this.repository.unreadCount(user);
      if (session !== this.session || request !== this.countRequest) return;
      if (revision !== this.revision) {
        void this.refreshCount();
        return;
      }
      this.unread.set(count);
    } catch {
      // The history is still available on demand. Reconnect will retry the badge.
    }
  }

  async load(older = false): Promise<void> {
    const user = this.userId();
    if (this.loading() || !this.repository || !user) return;
    const session = this.session;
    this.loading.set(true);
    this.failure.set(null);
    const before = older ? this.items()[this.items().length - 1] : undefined;
    try {
      const page = await this.repository.list(user, before);
      if (session !== this.session) return;
      const rows = page.slice(0, NOTIFICATION_PAGE_SIZE);
      this.more.set(page.length > NOTIFICATION_PAGE_SIZE);
      this.loaded = true;
      this.items.update((current) => {
        // Keep live inserts and read receipts that arrived during the request.
        const byId = new Map(rows.map((row) => [row.id, row]));
        for (const row of current) {
          if (older || !byId.has(row.id) || row.is_read) byId.set(row.id, row);
        }
        return [...byId.values()].sort(newestFirst);
      });
      if (!this.more()) {
        this.countRequest++;
        this.unread.set(this.items().filter((row) => !row.is_read).length);
      }
      if (this.open()) void this.markVisible();
    } catch {
      if (session === this.session) this.failure.set('load');
    } finally {
      if (session === this.session) this.loading.set(false);
    }
  }

  private onChange(item: InboxNotification): void {
    this.revision++;
    if (item.is_read) {
      if (this.items().some((row) => row.id === item.id))
        this.applyRead(new Set([item.id]));
      else this.unread.update((count) => Math.max(0, count - 1));
      return;
    }
    if (this.items().some((row) => row.id === item.id)) return;
    this.unread.update((count) => count + 1);
    if (!this.loaded && !this.loading()) return;
    this.items.update((rows) => [item, ...rows].sort(newestFirst));
    if (this.open()) void this.markVisible();
  }

  private applyRead(ids: Set<number>): void {
    const newlyRead = this.items().filter(
      (row) => !row.is_read && ids.has(row.id),
    );
    if (!newlyRead.length) return;
    this.revision++;
    this.items.update((rows) =>
      rows.map((row) => (ids.has(row.id) ? { ...row, is_read: true } : row)),
    );
    this.unread.update((count) => Math.max(0, count - newlyRead.length));
  }

  async markVisible(): Promise<void> {
    const user = this.userId();
    if (!this.open() || !user || !this.repository) return;
    const ids = this.items()
      .filter((row) => !row.is_read && !this.marking.has(row.id))
      .map((row) => row.id);
    if (!ids.length) return;
    const session = this.session;
    this.highlighted.update((previous) => new Set([...previous, ...ids]));
    ids.forEach((id) => this.marking.add(id));
    this.failure.set(null);
    try {
      await this.repository.markRead(user, ids);
      if (session === this.session) this.applyRead(new Set(ids));
    } catch {
      if (session === this.session) this.failure.set('read');
    } finally {
      if (session === this.session)
        ids.forEach((id) => this.marking.delete(id));
    }
  }
}

function newestFirst(a: InboxNotification, b: InboxNotification): number {
  return Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id;
}
