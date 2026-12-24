// Als config.js kopieren und mit den öffentlichen Supabase-Werten füllen.
// Niemals einen service_role-Key im Browser hinterlegen.
globalThis.SHIFTLY_CONFIG = {
  supabaseUrl: 'https://YOUR_PROJECT.supabase.co',
  supabaseAnonKey: 'YOUR_PUBLIC_ANON_KEY',
  vapidPublicKey: '', // Optional. Nur den öffentlichen VAPID-Schlüssel eintragen.
};
