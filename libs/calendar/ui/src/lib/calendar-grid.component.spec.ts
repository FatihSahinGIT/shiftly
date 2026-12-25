import { TestBed } from '@angular/core/testing';
import { calendarDays } from '@shiftly/shared-models';
import { expect, it, vi } from 'vitest';
import { CalendarGridComponent } from './calendar-grid.component';

it.each([true, false])(
  'öffnet vergangene Dienste nur als Details (Admin %s)',
  (admin) => {
    const fixture = TestBed.createComponent(CalendarGridComponent);
    const component = fixture.componentInstance;
    const yesterday = '2026-12-24';
    const today = '2026-12-25';
    const shift = { date: yesterday, type: 'early' };
    const days = calendarDays(new Date(2026, 11, 1), new Date(2026, 11, 25));
    for (const [key, value] of Object.entries({
      days,
      today,
      admin,
      family: !admin,
      selectedType: admin ? 'late' : null,
      shifts: new Map([
        [yesterday, shift],
        [today, { ...shift, date: today }],
      ]),
      appointments: new Map(),
      pickups: new Map(),
    }))
      fixture.componentRef.setInput(key, value);
    const select = vi.fn();
    const details = vi.fn();
    component.daySelected.subscribe(select);
    component.editShift.subscribe(details);
    fixture.detectChanges();
    const button = (date: string): HTMLButtonElement =>
      fixture.nativeElement.querySelector('#day-' + date + ' button');
    expect(button('2026-12-23').disabled).toBe(true);
    button(yesterday).click();
    expect(details).toHaveBeenCalledWith(shift);
    expect(select).not.toHaveBeenCalled();
    button(today).click();
    expect(select).toHaveBeenCalledWith(today);
  },
);
