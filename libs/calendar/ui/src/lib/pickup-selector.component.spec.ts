import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import {
  PickupSelectorComponent,
  PickupSelectorModel,
} from './pickup-selector.component';

function setup(ownPerson: PickupSelectorModel['ownPerson']) {
  const fixture = TestBed.createComponent(PickupSelectorComponent);
  const model: PickupSelectorModel = {
    date: '2026-12-24',
    shiftType: 'early',
    ownPerson,
  };
  fixture.componentRef.setInput('model', model);
  const selected = vi.fn();
  fixture.componentInstance.selected.subscribe(selected);
  fixture.detectChanges();
  const element: HTMLElement = fixture.nativeElement;
  return { fixture, element, selected, model };
}

it.each(['fatih', 'hatice'] as const)(
  'bietet %s nur die eigene Abholung an',
  (person) => {
    const { fixture, element, selected } = setup(person);
    expect(element.querySelectorAll('.person')).toHaveLength(1);
    element.querySelector<HTMLButtonElement>('.person--' + person)?.click();
    fixture.detectChanges();
    element.querySelector<HTMLButtonElement>('.save')?.click();
    expect(selected).toHaveBeenCalledWith({ person, catSitting: false });
  },
);

it('zeigt eine neue Abholung im offenen Dialog und behält sie beim Katzensitting bei', () => {
  const { fixture, element, selected, model } = setup('fatih');
  const button = element.querySelector<HTMLButtonElement>('.person--fatih');
  button?.click();
  fixture.detectChanges();
  fixture.componentRef.setInput('model', { ...model, selected: 'hatice' });
  fixture.detectChanges();
  expect(element.querySelector('#pickup-copy')?.textContent).toContain(
    'Hatice',
  );
  expect(element.querySelector('.person--hatice')).toBeNull();
  expect(button?.getAttribute('aria-pressed')).toBe('false');
  expect(element.querySelector('.remove')).toBeNull();
  const save = element.querySelector<HTMLButtonElement>('.save');
  expect(save?.disabled).toBe(true);
  element.querySelector<HTMLButtonElement>('.cat-sitting')?.click();
  fixture.detectChanges();
  save?.click();
  expect(selected).toHaveBeenCalledWith({ person: 'hatice', catSitting: true });
  button?.click();
  fixture.detectChanges();
  save?.click();
  expect(selected).toHaveBeenLastCalledWith({
    person: 'fatih',
    catSitting: true,
  });
});

it('bietet dem bisherigen gemeinsamen Konto keine Abholperson an', () => {
  const { element } = setup(null);
  expect(element.querySelector('.person')).toBeNull();
  expect(element.textContent).toContain('persönlichen Konto');
});
