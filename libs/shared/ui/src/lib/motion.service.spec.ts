import { TestBed } from '@angular/core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { MotionService } from './motion.service';

afterEach(() => vi.unstubAllGlobals());

it('wechselt bei reduzierter Bewegung ohne Animation vom Login zum Kalender', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)',
  }));
  const motion = TestBed.inject(MotionService);
  const login = document.createElement('section');
  const calendar = document.createElement('main');

  await motion.exit(login);
  motion.enter(calendar);

  expect(login.style.opacity).toBe('');
  expect(calendar.style.opacity).toBe('');
  expect(calendar.style.transform).toBe('');
});
