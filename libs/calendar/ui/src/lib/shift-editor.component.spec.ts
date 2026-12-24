import { TestBed } from '@angular/core/testing';
import { expect, it } from 'vitest';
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
