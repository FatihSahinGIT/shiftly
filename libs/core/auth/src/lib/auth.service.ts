import { computed, Inject, Injectable, signal } from '@angular/core';
import { NotificationService } from '@shiftly/core-data-access';
import { AppUser } from '@shiftly/shared-models';
import { AUTH_REPOSITORY, AuthRepository } from './auth.repository';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly currentUserState = signal<AppUser | null>(null);
  private initialization: Promise<void> | null = null;

  // Tests pass an in-memory repository; production resolves the configured adapter.
  constructor(
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(AUTH_REPOSITORY) private readonly repository: AuthRepository,
    // eslint-disable-next-line @angular-eslint/prefer-inject
    @Inject(NotificationService)
    private readonly notifications?: NotificationService,
  ) {
    repository.onSessionChange?.((userId) => {
      const current = this.currentUser();
      if (current && current.id !== userId) {
        this.currentUserState.set(null);
        void this.notifications?.initialize(userId);
      }
    });
  }

  readonly currentUser = this.currentUserState.asReadonly();
  readonly isAuthenticated = computed(() => this.currentUserState() !== null);
  readonly isAdmin = computed(() => this.currentUserState()?.role === 'admin');

  initialize(): Promise<void> {
    this.initialization ??= this.repository.restoreSession().then((user) => {
      this.currentUserState.set(user);
      void this.notifications?.initialize(user?.id ?? null);
    });
    return this.initialization;
  }

  async login(identifier: string, password: string): Promise<AppUser> {
    if (this.currentUser()) await this.notifications?.beforeLogout();
    try {
      const user = await this.repository.login(identifier, password);
      this.currentUserState.set(user);
      return user;
    } finally {
      const user = this.currentUser();
      if (user) void this.notifications?.initialize(user.id);
    }
  }

  async logout(): Promise<void> {
    await this.notifications?.beforeLogout();
    try {
      await this.repository.logout();
    } catch (error) {
      void this.notifications?.initialize(this.currentUser()?.id ?? null);
      throw error;
    }
    this.currentUserState.set(null);
  }

  requireAdmin(): AppUser {
    const user = this.currentUserState();
    if (!user || user.role !== 'admin') {
      throw new Error('Nur Administratoren dürfen Schichten verändern.');
    }
    return user;
  }

  requireFamily(): AppUser {
    const user = this.currentUserState();
    if (!user || user.role !== 'viewer') {
      throw new Error('Nur Familienkonten dürfen die Abholung festlegen.');
    }
    return user;
  }
}
