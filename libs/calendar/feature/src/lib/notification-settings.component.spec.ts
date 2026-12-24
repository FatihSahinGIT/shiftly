import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NotificationService } from '@shiftly/core-data-access';
import { expect, it, vi } from 'vitest';
import { NotificationSettingsComponent } from './notification-settings.component';

function setup(demo = false) {
  const push = {
    demo,
    available: true,
    installRequired: false,
    enabled: signal(false),
    busy: signal(false),
    permission: signal<NotificationPermission>('default'),
    error: signal(''),
    status: signal('Deaktiviert'),
    enableNotifications: vi.fn(),
    disableNotifications: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [{ provide: NotificationService, useValue: push }],
  });
  const fixture = TestBed.createComponent(NotificationSettingsComponent);
  fixture.detectChanges();
  const element: HTMLElement = fixture.nativeElement;
  return { push, fixture, element };
}

it('blendet die Push-Einstellung im Demo-Modus aus', () => {
  expect(setup(true).element.querySelector('section')).toBeNull();
});

it('aktiviert erst nach Klick und sperrt den Schalter während der Änderung', () => {
  const { push, fixture, element } = setup();
  const toggle = element.querySelector('button[role="switch"]');
  if (!(toggle instanceof HTMLButtonElement)) throw new Error('Schalter fehlt');
  expect(toggle.getAttribute('aria-checked')).toBe('false');
  expect(push.enableNotifications).not.toHaveBeenCalled();
  toggle.click();
  expect(push.enableNotifications).toHaveBeenCalledOnce();
  push.busy.set(true);
  fixture.detectChanges();
  expect(toggle.disabled).toBe(true);

  push.enabled.set(true);
  push.busy.set(false);
  fixture.detectChanges();
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  toggle.click();
  expect(push.disableNotifications).toHaveBeenCalledOnce();
});
