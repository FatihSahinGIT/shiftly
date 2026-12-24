import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { isCalendarDate } from '@shiftly/shared-models';
import { AuthService } from './auth.service';

export function calendarQuery(date: string | null) {
  return isCalendarDate(date) ? { date } : {};
}

export const authGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialize();
  return auth.isAuthenticated()
    ? true
    : router.createUrlTree(['/login'], {
        queryParams: calendarQuery(route.queryParamMap.get('date')),
      });
};

export const roleGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialize();
  return auth.isAdmin() ? true : router.createUrlTree(['/calendar']);
};

export const guestGuard: CanActivateFn = async (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialize();
  return auth.isAuthenticated()
    ? router.createUrlTree(['/calendar'], {
        queryParams: calendarQuery(route.queryParamMap.get('date')),
      })
    : true;
};
