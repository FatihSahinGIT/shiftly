import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { AppointmentEditorComponent } from './appointment-editor.component';

it('prüft alle Termine vor der gemeinsamen Speicherung und lässt verworfene Einträge weg', () => {
  const fixture = TestBed.createComponent(AppointmentEditorComponent);
  const editor = fixture.componentInstance;
  const save = vi.fn();
  const submit = () => editor.submit(new Event('submit'));
  editor.save.subscribe(save);
  fixture.componentRef.setInput('model', {
    startAt: '2026-12-31T12:00',
    endAt: '2026-12-31T13:00',
  });
  fixture.detectChanges();
  editor.update(0, { title: ' Feier ' });
  editor.addAppointment();
  expect(editor.drafts()[1].startAt).toBe('2027-01-01T12:00');
  submit();
  expect(save).not.toHaveBeenCalled();
  expect(editor.validationError()).toContain('Termin 2');
  editor.update(1, { title: 'Brunch', endAt: '2027-01-01T09:00' });
  submit();
  expect(save).not.toHaveBeenCalled();
  editor.update(1, { endAt: '2027-01-01T14:00' });
  editor.addAppointment();
  editor.removeAppointment(2);
  submit();
  expect(save).toHaveBeenCalledExactlyOnceWith([
    {
      title: 'Feier',
      startAt: new Date('2026-12-31T12:00').toISOString(),
      endAt: new Date('2026-12-31T13:00').toISOString(),
    },
    {
      title: 'Brunch',
      startAt: new Date('2027-01-01T12:00').toISOString(),
      endAt: new Date('2027-01-01T14:00').toISOString(),
    },
  ]);
  fixture.componentRef.setInput('busy', true);
  submit();
  expect(save).toHaveBeenCalledOnce();
});
