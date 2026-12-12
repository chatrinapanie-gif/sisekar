/**
 * Modul Keamanan Siber (Cyber Security & Hardening) untuk SISEKAR RSUD Aeramo
 * Melindungi dari:
 * 1. Inspeksi kode & devtools (F12, Inspect Element, View Source) pada kiosk/publik
 * 2. Brute-force serangan PIN petugas (client + server lockout)
 * 3. Formula injection, CSV injection & XSS pada formulir dan Google Sheets
 * 4. Validasi URL aman (anti-XSS URI & allowlist Web App Google Apps Script)
 * 5. Pembuatan token PIN acak dengan CSPRNG Web Crypto
 */

const APPS_SCRIPT_URL_REGEX =
  /^https:\/\/script\.google\.com\/macros\/(?:u\/\d+\/)?s\/[A-Za-z0-9_-]{10,220}\/exec$/;

/**
 * Validasi ketat URL Web App Google Apps Script resmi
 */
export function isValidAppsScriptWebAppUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (/[\x00-\x1F\x7F'"`\\<>]/.test(trimmed)) return false;

  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      APPS_SCRIPT_URL_REGEX.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

/**
 * Validasi tautan eksternal aman (memblokir javascript:, data:, vbscript:)
 */
export function isSafeExternalUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Sanitasi input pasien agar aman dari XSS, URI berbahaya, dan Spreadsheet Formula Injection
 * (Mencegah karakter =, +, -, @, TAB, CR di awal string yang dapat dieksekusi oleh Google Sheets / Excel)
 */
export function sanitizeInput(input: string, maxLength = 2000): string {
  if (!input || typeof input !== 'string') return '';
  let cleaned = input
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<[^>]*>?/gm, '')
    .replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    .trim();

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }

  // Mencegah Formula Injection di Google Sheets (=, +, -, @, TAB, CR)
  if (/^[=+\-@\t\r]/.test(cleaned)) {
    cleaned = "'" + cleaned;
  }

  return cleaned;
}

/**
 * Sanitasi sel CSV untuk mencegah Formula Injection saat dibuka di Excel / LibreOffice / Sheets
 */
export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();
  const safe = /^[=+\-@\t\r]/.test(str) ? "'" + str : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Generator 6 digit PIN menggunakan Web Crypto CSPRNG
 */
export function generateSecure6DigitPin(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const arr = new Uint32Array(1);
    const maxUnbiased = 4294000000;
    let rand = 0;
    do {
      crypto.getRandomValues(arr);
      rand = arr[0];
    } while (rand >= maxUnbiased);
    return String(100000 + (rand % 900000));
  }
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * Manajemen Anti-Brute Force untuk Login Petugas
 */
const ATTEMPT_STORAGE_KEY = 'sisekar_sec_attempts';
const LOCKOUT_UNTIL_KEY = 'sisekar_sec_lockout';

export interface SecurityStatus {
  isLocked: boolean;
  remainingSeconds: number;
  attemptsCount: number;
}

export function getSecurityStatus(): SecurityStatus {
  try {
    const lockoutUntil = parseInt(sessionStorage.getItem(LOCKOUT_UNTIL_KEY) || '0', 10);
    const now = Date.now();

    if (lockoutUntil > now) {
      const remaining = Math.ceil((lockoutUntil - now) / 1000);
      return { isLocked: true, remainingSeconds: remaining, attemptsCount: 5 };
    }

    const attempts = parseInt(sessionStorage.getItem(ATTEMPT_STORAGE_KEY) || '0', 10);
    return { isLocked: false, remainingSeconds: 0, attemptsCount: attempts };
  } catch {
    return { isLocked: false, remainingSeconds: 0, attemptsCount: 0 };
  }
}

export function recordFailedAttempt(): SecurityStatus {
  try {
    const attempts = parseInt(sessionStorage.getItem(ATTEMPT_STORAGE_KEY) || '0', 10) + 1;
    sessionStorage.setItem(ATTEMPT_STORAGE_KEY, String(attempts));

    let lockoutDurationMs = 0;
    if (attempts >= 5) {
      lockoutDurationMs = 5 * 60 * 1000; // 5 menit
    } else if (attempts >= 3) {
      lockoutDurationMs = 30 * 1000; // 30 detik
    }

    if (lockoutDurationMs > 0) {
      const lockoutUntil = Date.now() + lockoutDurationMs;
      sessionStorage.setItem(LOCKOUT_UNTIL_KEY, String(lockoutUntil));
      return {
        isLocked: true,
        remainingSeconds: Math.ceil(lockoutDurationMs / 1000),
        attemptsCount: attempts,
      };
    }

    return { isLocked: false, remainingSeconds: 0, attemptsCount: attempts };
  } catch {
    return { isLocked: false, remainingSeconds: 0, attemptsCount: 1 };
  }
}

export function resetFailedAttempts(): void {
  try {
    sessionStorage.removeItem(ATTEMPT_STORAGE_KEY);
    sessionStorage.removeItem(LOCKOUT_UNTIL_KEY);
  } catch {
    // ignore
  }
}

/**
 * Mengaktifkan proteksi anti-inspeksi pada aplikasi survei kiosk
 * Menghalangi:
 * - Klik Kanan (Context Menu) di luar kolom input teks
 * - Shortcut DevTools: F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, Ctrl+U
 */
export function initializeClientSecurityProtections(): () => void {
  if (typeof window === 'undefined') return () => {};

  const bannerStyle =
    'font-size: 16px; font-weight: bold; color: #dc2626; background: #fee2e2; padding: 8px 12px; border-radius: 6px;';
  const subStyle = 'font-size: 12px; color: #1e293b;';
  console.log('%c⚠️ PERINGATAN SISTEM KEAMANAN SISEKAR RSUD AERAMO', bannerStyle);
  console.log(
    '%cAplikasi ini diproteksi oleh modul Cyber Security. Seluruh aktivitas formulir dan autentikasi diawasi demi privasi data pasien.',
    subStyle
  );

  // Blokir Klik Kanan (kecuali input/textarea)
  const handleContextMenu = (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
      return;
    }
    e.preventDefault();
  };

  // Blokir Tombol Shortcut Inspeksi
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'F12') {
      e.preventDefault();
      return false;
    }

    if (
      (e.ctrlKey || e.metaKey) &&
      e.shiftKey &&
      ['I', 'i', 'J', 'j', 'C', 'c'].includes(e.key)
    ) {
      e.preventDefault();
      return false;
    }

    if ((e.ctrlKey || e.metaKey) && ['U', 'u'].includes(e.key)) {
      e.preventDefault();
      return false;
    }
  };

  window.addEventListener('contextmenu', handleContextMenu);
  window.addEventListener('keydown', handleKeyDown);

  return () => {
    window.removeEventListener('contextmenu', handleContextMenu);
    window.removeEventListener('keydown', handleKeyDown);
  };
}
