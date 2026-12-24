import { InjectionToken } from '@angular/core';
import { RuntimeConfig } from '@shiftly/shared-models';

interface RuntimeGlobal {
  SHIFTLY_CONFIG?: RuntimeConfig;
}

export const RUNTIME_CONFIG = new InjectionToken<RuntimeConfig>(
  'SHIFTLY_RUNTIME_CONFIG',
  {
    providedIn: 'root',
    factory: () => {
      const candidate = (globalThis as typeof globalThis & RuntimeGlobal)
        .SHIFTLY_CONFIG;
      return candidate ?? {};
    },
  },
);

export function hasSupabaseConfig(config: RuntimeConfig): boolean {
  return Boolean(config.supabaseUrl?.trim() && config.supabaseAnonKey?.trim());
}

export function vapidPublicKey(config: RuntimeConfig): string | null {
  const key = config.vapidPublicKey;
  // Uncompressed P-256 public key, base64url without padding.
  return typeof key === 'string' && /^B[A-P][A-Za-z0-9_-]{85}$/.test(key.trim())
    ? key.trim()
    : null;
}
