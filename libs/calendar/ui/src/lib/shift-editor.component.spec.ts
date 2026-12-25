import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { ShiftEditorComponent } from './shift-editor.component';

it('zeigt Mama die Abholperson nur am zugehörigen Diensttag', () => {
  const fixture = TestBed.createComponent(ShiftEditorComponent);
  const dialog: HTMLElement = fixture.nativeElement;
  fixture.componentRef.setInput('model', {
    date: '2026-12-24',
    initialType: 'late',
  });
  fixture.componentRef.setInput('pickupName', 'Fatih');
  fixture.detectChanges();
  const title = dialog.querySelector('h2');
  expect(title?.textContent).toContain('24. Dezember 2026');
  expect(dialog.textContent).toMatch(/Fatih\s+übernimmt die Abholung/);

  fixture.componentInstance.note.set('Noch nicht gespeichert');
  fixture.componentRef.setInput('pickupName', 'Hatice');
  fixture.detectChanges();
  expect(dialog.textContent).toContain('Hatice');
  expect(fixture.componentInstance.note()).toBe('Noch nicht gespeichert');

  fixture.componentRef.setInput('pickupName', undefined);
  fixture.componentRef.setInput('model', {
    date: '2026-12-25',
    initialType: 'early',
  });
  fixture.detectChanges();
  expect(dialog.textContent).not.toContain('Fatih');
  expect(dialog.textContent).not.toContain('Hatice');
});

it('speichert neue Dienste zusammen und lässt entfernte Entwürfe weg', () => {
  const fixture = TestBed.createComponent(ShiftEditorComponent);
  const editor = fixture.componentInstance;
  const save = vi.fn();
  editor.save.subscribe(save);
  fixture.componentRef.setInput('model', {
    date: '2026-12-30',
    initialType: 'late',
  });
  fixture.componentRef.setInput('shifts', new Map([['2026-12-31', {}]]));
  fixture.detectChanges();
  editor.addShift();
  expect(editor.additional()[0].date).toBe('2027-01-01');
  editor.changeShift(0, { date: '2026-12-31' });
  editor.submit();
  expect(save).not.toHaveBeenCalled();
  expect(editor.validationError()).toContain('bereits belegt');
  editor.changeShift(0, { date: '2026-12-30' });
  editor.submit();
  expect(save).not.toHaveBeenCalled();
  editor.changeShift(0, { date: '2027-01-03', type: 'night' });
  editor.addShift();
  editor.removeShift(1);
  editor.submit();
  expect(save).toHaveBeenCalledExactlyOnceWith([
    { date: '2026-12-30', type: 'late' },
    { date: '2027-01-03', type: 'night' },
  ]);
  fixture.componentRef.setInput('busy', true);
  editor.submit();
  expect(save).toHaveBeenCalledOnce();
});
