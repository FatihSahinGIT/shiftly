import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
  STORAGE,
  MemoryStorageAdapter,
  RUNTIME_CONFIG,
} from '@shiftly/core-data-access';
import { appRoutes } from './app.routes';
import { App } from './app';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();
  });

  it('erstellt die Anwendung', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    expect(fixture.componentInstance).toBeTruthy();
  });
});

describe('Push-Links', () => {
  it('übergibt nur gültige Kalendertage an die Loginroute', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(appRoutes),
        { provide: STORAGE, useValue: new MemoryStorageAdapter() },
        { provide: RUNTIME_CONFIG, useValue: {} },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/calendar?date=2028-02-29&other=value');
    expect(router.url).toBe('/login?date=2028-02-29');
    await router.navigateByUrl('/calendar?date=2027-02-29');
    expect(router.url).toBe('/login');
    await router.navigateByUrl('/calendar?month=2027-02&other=value');
    expect(router.url).toBe('/login?month=2027-02');
    await router.navigateByUrl('/calendar?month=2027-13');
    expect(router.url).toBe('/login');
  });
});
