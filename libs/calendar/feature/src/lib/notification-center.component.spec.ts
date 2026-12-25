import { OverlayContainer } from '@angular/cdk/overlay';
import { _CdkPrivateStyleLoader } from '@angular/cdk/private';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '@shiftly/core-auth';
import {
  InboxNotification,
  NOTIFICATION_CENTER_REPOSITORY,
  NOTIFICATION_PAGE_SIZE,
} from '@shiftly/core-data-access';
import { expect, it, vi } from 'vitest';
import { NotificationCenterComponent } from './notification-center.component';

function row(id: number, read = false): InboxNotification {
  return {
    id,
    recipient_id: 'hatice',
    title: 'Abholung eingetragen 🚗',
    message: 'Nachricht ' + id,
    created_at: new Date(Date.UTC(2026, 11, 24, 10, id)).toISOString(),
    is_read: read,
  };
}

function setup(rows: InboxNotification[] = []) {
  const currentUser = signal<{ id: string } | null>({ id: 'hatice' });
  const stop = vi.fn();
  const repo = {
    list: vi.fn<() => Promise<InboxNotification[]>>().mockResolvedValue(rows),
    unreadCount: vi
      .fn()
      .mockResolvedValue(rows.filter((item) => !item.is_read).length),
    markRead: vi.fn().mockResolvedValue(undefined),
    watch: vi.fn<
      (
        user: string,
        ready: () => void,
        change: (item: InboxNotification) => void,
      ) => () => void
    >((_, ready) => {
      ready();
      return stop;
    }),
  };
  TestBed.configureTestingModule({
    providers: [
      // jsdom cannot parse the CDK overlay stylesheet's CSS @layer rules.
      { provide: _CdkPrivateStyleLoader, useValue: { load: vi.fn() } },
      { provide: AuthService, useValue: { currentUser } },
      { provide: NOTIFICATION_CENTER_REPOSITORY, useValue: repo },
    ],
  });
  const fixture = TestBed.createComponent(NotificationCenterComponent);
  const component = fixture.componentInstance;
  const host: HTMLElement = fixture.nativeElement;
  const panel = TestBed.inject(OverlayContainer).getContainerElement();
  const detect = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    // The batched read receipt follows the history request.
    await fixture.whenStable();
    fixture.detectChanges();
  };
  fixture.detectChanges();
  const bell = host.querySelector('button') as HTMLButtonElement;
  return {
    fixture,
    component,
    host,
    panel,
    repo,
    stop,
    currentUser,
    bell,
    detect,
    change: repo.watch.mock.calls[0][2],
  };
}

it('lädt den Verlauf erst beim Öffnen, markiert nur ungelesene Einträge und bewahrt die Farbe bis zum Schließen', async () => {
  const { host, panel, repo, bell, detect } = setup([
    row(1, true),
    row(3),
    row(2),
  ]);
  await detect();
  expect(host.querySelector('.badge')?.textContent).toBe('2');
  expect(repo.list).not.toHaveBeenCalled();
  bell.click();
  await detect();
  expect(
    [...panel.querySelectorAll('li p')].map((item) => item.textContent),
  ).toEqual(['Nachricht 3', 'Nachricht 2', 'Nachricht 1']);
  expect(panel.querySelector('time')?.getAttribute('datetime')).toBe(
    row(3).created_at,
  );
  expect(panel.querySelector('time')?.textContent).toContain('24.12.2026');
  expect(repo.markRead).toHaveBeenCalledWith('hatice', [3, 2]);
  expect(host.querySelector('.badge')).toBeNull();
  expect(panel.querySelectorAll('li.unread')).toHaveLength(2);
  panel.querySelector<HTMLButtonElement>('.close')?.click();
  await detect();
  bell.click();
  await detect();
  expect(panel.querySelectorAll('li.unread')).toHaveLength(0);
  expect(repo.list).toHaveBeenCalledOnce();
  expect(repo.markRead).toHaveBeenCalledOnce();
});

it('markiert keine ältere Seite, bevor sie angezeigt wird', async () => {
  const rows = Array.from({ length: NOTIFICATION_PAGE_SIZE + 1 }, (_, i) =>
    row(NOTIFICATION_PAGE_SIZE + 1 - i),
  );
  const { host, panel, repo, bell, detect } = setup(rows);
  await detect();
  bell.click();
  await detect();
  expect(panel.querySelectorAll('li')).toHaveLength(NOTIFICATION_PAGE_SIZE);
  expect(repo.markRead.mock.calls[0][1]).not.toContain(1);
  expect(host.querySelector('.badge')?.textContent).toBe('1');
  repo.list.mockResolvedValue([row(1)]);
  panel.querySelector<HTMLButtonElement>('.more')?.click();
  await detect();
  expect(repo.list).toHaveBeenLastCalledWith('hatice', row(2, true));
  expect(repo.markRead).toHaveBeenLastCalledWith('hatice', [1]);
  expect(panel.querySelectorAll('li.unread')).toHaveLength(rows.length);
  expect(host.querySelector('.badge')).toBeNull();
});

it('aktualisiert Badge und geöffneten Verlauf direkt über Realtime', async () => {
  const { host, panel, repo, bell, detect, change } = setup();
  await detect();
  expect(host.querySelector('.badge')).toBeNull();
  change(row(1));
  await detect();
  expect(host.querySelector('.badge')?.textContent).toBe('1');
  change(row(1, true));
  await detect();
  expect(host.querySelector('.badge')).toBeNull();
  bell.click();
  await detect();
  expect(panel.textContent).toContain('Noch keine Benachrichtigungen');
  change(row(2));
  await detect();
  change(row(2, true));
  await detect();
  expect(panel.querySelector('li.unread')?.textContent).toContain(
    'Nachricht 2',
  );
  expect(repo.markRead).toHaveBeenCalledOnce();
  expect(repo.unreadCount).toHaveBeenCalledOnce();
  expect(repo.list).toHaveBeenCalledOnce();
  expect(host.querySelector('.badge')).toBeNull();
});

it('erhält bei einem Schreibfehler den Badge und erlaubt einen zweiten Versuch', async () => {
  const { repo, bell, host, panel, detect } = setup([row(1)]);
  repo.markRead.mockRejectedValueOnce(new Error());
  bell.click();
  await detect();
  expect(host.querySelector('.badge')?.textContent).toBe('1');
  panel.querySelector<HTMLButtonElement>('.error button')?.click();
  await detect();
  expect(repo.markRead).toHaveBeenCalledTimes(2);
  expect(host.querySelector('.badge')).toBeNull();
  expect(panel.querySelectorAll('li.unread')).toHaveLength(1);
});

it('verwirft nach Abmeldung ausstehende Antworten und entfernt den Kanal', async () => {
  const { component, repo, bell, detect, stop, currentUser, change } = setup([
    row(1),
  ]);
  let resolve: (rows: InboxNotification[]) => void = () => undefined;
  repo.list.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  bell.click();
  currentUser.set(null);
  await detect();
  resolve([row(1)]);
  change(row(2));
  await detect();
  expect(stop).toHaveBeenCalledOnce();
  expect(component.open()).toBe(false);
  expect(component.unread()).toBe(0);
  expect(component.items()).toEqual([]);
  expect(repo.markRead).not.toHaveBeenCalled();
});

it('markiert bei vorzeitigem Schließen erst nach erneutem Öffnen', async () => {
  const { component, repo, bell, detect } = setup([row(1)]);
  let resolve: (rows: InboxNotification[]) => void = () => undefined;
  repo.list.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  bell.click();
  component.close();
  resolve([row(1)]);
  await detect();
  expect(repo.markRead).not.toHaveBeenCalled();
  expect(component.unread()).toBe(1);
  bell.click();
  await detect();
  expect(repo.list).toHaveBeenCalledOnce();
  expect(repo.markRead).toHaveBeenCalledWith('hatice', [1]);
});

it('gleicht nach Wiederverbindung verpasste Nachrichten ab', async () => {
  const { component, repo, bell, detect } = setup([row(1, true)]);
  await detect();
  bell.click();
  await detect();
  component.close();
  await detect();
  repo.unreadCount.mockResolvedValue(1);
  repo.list.mockResolvedValue([row(2), row(1, true)]);
  const reconnect = repo.watch.mock.calls[0][1];
  reconnect();
  await detect();
  expect(component.unread()).toBe(1);
  expect(repo.list).toHaveBeenCalledOnce();
  bell.click();
  await detect();
  expect(component.items().map((item) => item.id)).toEqual([2, 1]);
  expect(repo.markRead).toHaveBeenCalledWith('hatice', [2]);
});
