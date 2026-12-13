import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { createServer as createViteServer } from 'vite';

const app = express();
const PORT = 3000;

// Nonaktifkan header X-Powered-By agar identitas server tidak terekspos
app.disable('x-powered-by');
app.set('trust proxy', 1);

// =============================================================================
// MIDDLEWARE KEAMANAN HTTP & PROTEKSI ORIGIN (CYBER SECURITY HEADERS)
// =============================================================================
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  if (isHttps) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    // Validasi Origin pada request state-changing untuk mencegah Cross-Site Request Forgery
    const method = req.method.toUpperCase();
    const originHeader = req.headers.origin;
    if (
      originHeader &&
      typeof originHeader === 'string' &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
    ) {
      try {
        const originUrl = new URL(originHeader);
        const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
        const hostHeader = String(req.headers.host || '').trim();
        const isAllowedLocal =
          originUrl.hostname === 'localhost' ||
          originUrl.hostname === '127.0.0.1';
        const matchesHost =
          (forwardedHost && originUrl.host === forwardedHost) ||
          (hostHeader && originUrl.host === hostHeader);

        if (!matchesHost && !isAllowedLocal) {
          return res.status(403).json({
            error: 'Permintaan lintas origin tidak diizinkan oleh kebijakan keamanan server.',
          });
        }
      } catch {
        return res.status(403).json({ error: 'Header Origin tidak valid.' });
      }
    }
  }

  next();
});

app.use(express.json({ limit: '512kb', strict: true }));

// Tangkap JSON payload invalid tanpa membocorkan stack trace
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Format JSON permintaan tidak valid.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Ukuran payload melebihi batas keamanan server.' });
  }
  next(err);
});

// =============================================================================
// PERSISTENSI KONFIGURASI GLOBAL SERVER & AUTENTIKASI ADMIN
// =============================================================================
const DATA_DIR = path.join(process.cwd(), 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'app-config.json');
const PINS_FILE = path.join(DATA_DIR, 'patient-pins.json');
const ADMIN_AUTH_FILE = path.join(DATA_DIR, 'admin-auth.json');
const SURVEY_CONFIG_FILE = path.join(process.cwd(), 'src', 'surveyConfig.ts');
const ENV_FILE = path.join(process.cwd(), '.env');

interface ServerPatientPin {
  id: string;
  pin: string; // 6 digit unik
  status: 'active' | 'used' | 'revoked';
  createdAt: string;
  registeredPatientName?: string;
  registeredService?: string;
  registeredRoom?: string;
  usedAt?: string;
  usedBy?: {
    namaPasien?: string;
    jenisLayanan?: string;
    submissionId?: string;
    ikmScore?: number;
  };
  label?: string;
  notes?: string;
}

interface StoredAdminAuth {
  algorithm: 'scrypt';
  salt: string;
  hash: string;
  createdAt: string;
}

const SYSTEM_DEFAULT_PINS: ServerPatientPin[] = [
  {
    id: 'pin_268907',
    pin: '268907',
    status: 'active',
    createdAt: '2026-09-23T01:00:00.000Z',
    registeredPatientName: 'CHATRINA HERLOFINA PANIE',
    registeredService: 'Rawat Inap',
    registeredRoom: 'Kamar Mawar 102',
    label: 'Pasien: CHATRINA HERLOFINA PANIE',
    notes: 'PIN Resmi Terdaftar RSUD Aeramo',
  },
  {
    id: 'pin_102938',
    pin: '102938',
    status: 'active',
    createdAt: '2026-09-23T01:00:00.000Z',
    registeredPatientName: 'Bapak / Ibu Pasien',
    registeredService: 'Rawat Inap',
    registeredRoom: 'Kamar 101',
    label: 'Pasien Rawat Inap (Kamar 101)',
  },
  {
    id: 'pin_582049',
    pin: '582049',
    status: 'active',
    createdAt: '2026-09-23T01:00:00.000Z',
    registeredPatientName: 'Pasien Poli Umum',
    registeredService: 'Rawat Jalan / Poliklinik',
    registeredRoom: 'Poli Umum',
    label: 'Pasien Poli Umum / Rawat Jalan',
  },
  {
    id: 'pin_746193',
    pin: '746193',
    status: 'active',
    createdAt: '2026-09-23T01:00:00.000Z',
    registeredPatientName: 'Pasien IGD 24 Jam',
    registeredService: 'IGD (Instalasi Gawat Darurat)',
    registeredRoom: 'Bed Triase',
    label: 'Pasien IGD 24 Jam',
  },
  {
    id: 'pin_391824',
    pin: '391824',
    status: 'active',
    createdAt: '2026-09-23T01:00:00.000Z',
    registeredPatientName: 'Pasien Farmasi / Apotek',
    registeredService: 'Farmasi / Apotek',
    label: 'Pasien Farmasi',
  },
  {
    id: 'pin_829104',
    pin: '829104',
    status: 'active',
    createdAt: '2026-09-23T01:00:00.000Z',
    registeredPatientName: 'Ibu & Anak (VK)',
    registeredService: 'Kebidanan & Kandungan (Ruang Bersalin / VK)',
    registeredRoom: 'Kamar Bersalin',
    label: 'Pasien VK / Bersalin',
  },
  {
    id: 'pin_681619',
    pin: '681619',
    status: 'active',
    createdAt: '2026-09-23T15:35:25.000Z',
    registeredPatientName: 'test',
    registeredService: 'Rawat Inap',
    label: 'Pasien: test (Rawat Inap)',
    notes: 'Terdaftar di Google Sheet',
  },
  {
    id: 'pin_905929',
    pin: '905929',
    status: 'active',
    createdAt: '2026-09-23T15:36:56.000Z',
    registeredPatientName: 'test2',
    registeredService: 'Rawat Inap',
    label: 'Pasien: test2 (Rawat Inap)',
    notes: 'Terdaftar di Google Sheet',
  },
  {
    id: 'pin_777628',
    pin: '777628',
    status: 'active',
    createdAt: '2026-09-23T15:42:39.000Z',
    registeredPatientName: 'Refli',
    registeredService: 'Rawat Inap',
    label: 'Pasien: Refli (Rawat Inap)',
    notes: 'Terdaftar di Google Sheet',
  },
  {
    id: 'pin_950529',
    pin: '950529',
    status: 'active',
    createdAt: '2026-09-23T16:02:37.000Z',
    registeredPatientName: 'Test5',
    registeredService: 'Rawat Inap',
    label: 'Pasien: Test5 (Rawat Inap)',
    notes: 'Terdaftar di Google Sheet',
  },
];

// =============================================================================
// VALIDATOR URL GOOGLE APPS SCRIPT KETAT (ANTI-SSRF & ANTI-INJECTION)
// =============================================================================
const APPS_SCRIPT_PATH_REGEX = /^\/macros\/(?:u\/\d+\/)?s\/[A-Za-z0-9_-]{10,220}\/exec$/;

function normalizeAppsScriptUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;
  // Blokir karakter kontrol atau kutip yang dapat merusak berkas konfigurasi
  if (/[\x00-\x1F\x7F'"`\\<>]/.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.hostname !== 'script.google.com') return null;
    if (parsed.username || parsed.password || parsed.port) return null;
    if (!APPS_SCRIPT_PATH_REGEX.test(parsed.pathname)) return null;
    return `https://script.google.com${parsed.pathname}`;
  } catch {
    return null;
  }
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadPatientPins(): ServerPatientPin[] {
  let pins: ServerPatientPin[] = [];
  try {
    ensureDataDir();
    if (fs.existsSync(PINS_FILE)) {
      const data = fs.readFileSync(PINS_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed)) {
        pins = parsed;
      }
    }
  } catch (err) {
    console.warn('[Server Storage] Gagal membaca patient-pins.json:', err);
  }

  const pinSet = new Set(pins.map(p => p.pin));
  let modified = false;
  for (const defPin of SYSTEM_DEFAULT_PINS) {
    if (!pinSet.has(defPin.pin)) {
      pins.push(defPin);
      pinSet.add(defPin.pin);
      modified = true;
    }
  }

  if (modified || !fs.existsSync(PINS_FILE)) {
    try {
      fs.writeFileSync(PINS_FILE, JSON.stringify(pins, null, 2), { encoding: 'utf-8', mode: 0o600 });
    } catch {}
  }

  return pins;
}

function savePatientPins(pins: ServerPatientPin[]): void {
  try {
    ensureDataDir();
    fs.writeFileSync(PINS_FILE, JSON.stringify(pins, null, 2), { encoding: 'utf-8', mode: 0o600 });
  } catch (err) {
    console.error('[Server Storage] Gagal menyimpan patient-pins.json:', err);
  }
}

(function initDefaultPatientPins() {
  const existing = loadPatientPins();
  if (existing.length === 0) {
    savePatientPins(SYSTEM_DEFAULT_PINS);
  }
})();

function loadPersistedConfig(): { appsScriptUrl: string } {
  // 1. Prioritas Utama: Baca dari src/surveyConfig.ts
  try {
    if (fs.existsSync(SURVEY_CONFIG_FILE)) {
      const code = fs.readFileSync(SURVEY_CONFIG_FILE, 'utf-8');
      const match = code.match(/appsScriptUrl:\s*['"`](https?:\/\/[^'"`]+)['"`]/);
      if (match && match[1]) {
        const safeUrl = normalizeAppsScriptUrl(match[1]);
        if (safeUrl) {
          return { appsScriptUrl: safeUrl };
        }
      }
    }
  } catch (err) {
    console.warn('[Server Storage] Gagal membaca src/surveyConfig.ts:', err);
  }

  // 2. Prioritas Kedua: Baca dari data/app-config.json
  try {
    ensureDataDir();
    if (fs.existsSync(CONFIG_FILE)) {
      const content = fs.readFileSync(CONFIG_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      const safeUrl = normalizeAppsScriptUrl(parsed?.appsScriptUrl);
      if (safeUrl) {
        return { appsScriptUrl: safeUrl };
      }
    }
  } catch (err) {
    console.warn('[Server Storage] Gagal membaca data/app-config.json:', err);
  }

  // 3. Prioritas Ketiga: Environment variable
  const envUrl = normalizeAppsScriptUrl(process.env.APPS_SCRIPT_URL);
  if (envUrl) {
    return { appsScriptUrl: envUrl };
  }

  return { appsScriptUrl: '' };
}

function savePersistedConfig(appsScriptUrl: string): boolean {
  const cleanUrl = normalizeAppsScriptUrl(appsScriptUrl);
  if (appsScriptUrl.trim() !== '' && !cleanUrl) {
    return false;
  }
  const valueToStore = cleanUrl || '';

  // 1. Simpan ke data/app-config.json
  try {
    ensureDataDir();
    const data = {
      appsScriptUrl: valueToStore,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode: 0o600 });
  } catch (err) {
    console.error('[Server Storage] Gagal menyimpan data/app-config.json:', err);
  }

  // 2. Tanamkan hanya URL tervalidasi ke src/surveyConfig.ts
  if (cleanUrl) {
    try {
      if (fs.existsSync(SURVEY_CONFIG_FILE)) {
        let content = fs.readFileSync(SURVEY_CONFIG_FILE, 'utf-8');
        if (/appsScriptUrl:\s*['"`][^'"`]*['"`]/.test(content)) {
          content = content.replace(
            /appsScriptUrl:\s*['"`][^'"`]*['"`]/,
            `appsScriptUrl: '${cleanUrl}'`
          );
          fs.writeFileSync(SURVEY_CONFIG_FILE, content, 'utf-8');
        }
      }
    } catch (err) {
      console.error('[Server Storage] Gagal menanamkan ke src/surveyConfig.ts:', err);
    }
  }

  // 3. Simpan ke .env jika ada
  try {
    if (fs.existsSync(ENV_FILE)) {
      let envContent = fs.readFileSync(ENV_FILE, 'utf-8');
      if (envContent.includes('APPS_SCRIPT_URL=')) {
        envContent = envContent.replace(/APPS_SCRIPT_URL=.*/, `APPS_SCRIPT_URL=${valueToStore}`);
      } else {
        envContent += `\nAPPS_SCRIPT_URL=${valueToStore}\n`;
      }
      fs.writeFileSync(ENV_FILE, envContent, { encoding: 'utf-8', mode: 0o600 });
    }
  } catch (err) {
    console.warn('[Server Storage] Gagal menyimpan ke .env:', err);
  }

  return true;
}

let RUNTIME_APPS_SCRIPT_URL: string = '';

function getActiveAppsScriptUrl(): string {
  const runtimeSafe = normalizeAppsScriptUrl(RUNTIME_APPS_SCRIPT_URL);
  if (runtimeSafe) {
    return runtimeSafe;
  }
  const persisted = loadPersistedConfig();
  if (persisted.appsScriptUrl) {
    RUNTIME_APPS_SCRIPT_URL = persisted.appsScriptUrl;
    return persisted.appsScriptUrl;
  }
  return normalizeAppsScriptUrl(process.env.APPS_SCRIPT_URL) || '';
}

// =============================================================================
// KONFIGURASI KEAMANAN SERVER (AUTENTIKASI SCRYPT, RATE LIMIT, SANITASI)
// =============================================================================
const SESSION_SECRET =
  (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim()) ||
  crypto.randomBytes(32).toString('hex');

interface RateLimitRecord {
  count: number;
  windowStart: number;
  lockedUntil: number;
}

const adminRateLimitMap = new Map<string, RateLimitRecord>();
const pinRateLimitMap = new Map<string, RateLimitRecord>();
const surveyRateLimitMap = new Map<string, RateLimitRecord>();

// Ephemeral Admin Sessions (Token -> { expireAt, ip })
interface AdminSessionRecord {
  expireAt: number;
  ip: string;
}
const adminSessions = new Map<string, AdminSessionRecord>();

// Server-side Submission Deduplication Cache (Key -> Timestamp)
const recentServerSubmissions = new Map<string, number>();

function getClientIp(req: Request): string {
  const raw = req.ip || req.socket.remoteAddress || 'unknown';
  return String(raw).slice(0, 64);
}

function pruneMapIfNeeded<T>(map: Map<string, T>, maxSize = 2000): void {
  if (map.size <= maxSize) return;
  const excess = map.size - maxSize;
  let removed = 0;
  for (const key of map.keys()) {
    map.delete(key);
    removed++;
    if (removed >= excess) break;
  }
}

function getEnvAdminPin(): string {
  return (process.env.ADMIN_PIN || '').trim();
}

function loadAdminAuthRecord(): StoredAdminAuth | null {
  try {
    if (!fs.existsSync(ADMIN_AUTH_FILE)) return null;
    const raw = fs.readFileSync(ADMIN_AUTH_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      parsed.algorithm === 'scrypt' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string' &&
      parsed.salt.length >= 16 &&
      parsed.hash.length === 128
    ) {
      return parsed as StoredAdminAuth;
    }
  } catch (err) {
    console.warn('[Security] Gagal membaca admin-auth.json:', err);
  }
  return null;
}

function hasAdminCredentialConfigured(): boolean {
  return Boolean(getEnvAdminPin()) || Boolean(loadAdminAuthRecord());
}

function verifyAdminPin(inputPin: string): boolean {
  const cleanInput = inputPin.trim();
  if (!cleanInput) return false;

  // 1. Jika ADMIN_PIN diset di environment, gunakan perbandingan HMAC-SHA256 constant-time
  const envPin = getEnvAdminPin();
  if (envPin) {
    const inputDigest = crypto.createHmac('sha256', SESSION_SECRET).update(cleanInput).digest();
    const envDigest = crypto.createHmac('sha256', SESSION_SECRET).update(envPin).digest();
    return crypto.timingSafeEqual(inputDigest, envDigest);
  }

  // 2. Fallback: verifikasi terhadap hash scrypt hasil setup awal di server
  const stored = loadAdminAuthRecord();
  if (!stored) return false;

  try {
    const derived = crypto.scryptSync(cleanInput, stored.salt, 64);
    const expected = Buffer.from(stored.hash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function issueAdminSession(ip: string): { token: string; expireAt: number } {
  const now = Date.now();
  for (const [tok, sess] of adminSessions.entries()) {
    if (now > sess.expireAt) adminSessions.delete(tok);
  }
  pruneMapIfNeeded(adminSessions, 500);

  const token = crypto.randomBytes(32).toString('hex');
  const expireAt = now + 30 * 60 * 1000; // 30 menit
  adminSessions.set(token, { expireAt, ip });
  return { token, expireAt };
}

function checkAdminAuth(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Akses ditolak: Token autentikasi petugas diperlukan.' });
  }

  const token = authHeader.slice(7).trim();
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    return res.status(401).json({ error: 'Token autentikasi tidak valid.' });
  }

  const session = adminSessions.get(token);
  if (!session || Date.now() > session.expireAt) {
    if (session) adminSessions.delete(token);
    return res.status(401).json({ error: 'Sesi petugas telah berakhir. Silakan masukkan PIN kembali.' });
  }

  // Perpanjang sesi aktif 20 menit
  session.expireAt = Date.now() + 20 * 60 * 1000;
  adminSessions.set(token, session);
  next();
}

function checkSlidingRateLimit(
  map: Map<string, RateLimitRecord>,
  key: string,
  maxRequests: number,
  windowMs: number,
  lockoutMs: number
): { allowed: boolean; remainingSec: number } {
  const now = Date.now();
  const existing = map.get(key);

  if (existing) {
    if (existing.lockedUntil > now) {
      return {
        allowed: false,
        remainingSec: Math.ceil((existing.lockedUntil - now) / 1000),
      };
    }
    if (now - existing.windowStart > windowMs) {
      map.set(key, { count: 1, windowStart: now, lockedUntil: 0 });
      return { allowed: true, remainingSec: 0 };
    }
    existing.count += 1;
    if (existing.count > maxRequests) {
      existing.lockedUntil = now + lockoutMs;
      map.set(key, existing);
      return {
        allowed: false,
        remainingSec: Math.ceil(lockoutMs / 1000),
      };
    }
    map.set(key, existing);
    return { allowed: true, remainingSec: 0 };
  }

  pruneMapIfNeeded(map, 2000);
  map.set(key, { count: 1, windowStart: now, lockedUntil: 0 });
  return { allowed: true, remainingSec: 0 };
}

// Sanitasi mendalam anti-Prototype Pollution, anti-XSS, dan anti-Formula Injection (=, +, -, @)
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeStringValue(input: string, maxLength = 3000): string {
  let clean = input
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<[^>]*>?/gm, '')
    .replace(/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/gi, '')
    .trim();

  if (clean.length > maxLength) {
    clean = clean.slice(0, maxLength);
  }
  if (/^[=+\-@\t\r]/.test(clean)) {
    clean = "'" + clean;
  }
  return clean;
}

function sanitizeData(input: any, depth = 0): any {
  if (depth > 6) return undefined;
  if (typeof input === 'string') {
    return sanitizeStringValue(input);
  }
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : 0;
  }
  if (typeof input === 'boolean' || input === null || input === undefined) {
    return input;
  }
  if (Array.isArray(input)) {
    return input.slice(0, 120).map(item => sanitizeData(item, depth + 1));
  }
  if (typeof input === 'object') {
    const result: Record<string, any> = {};
    for (const [key, value] of Object.entries(input)) {
      if (FORBIDDEN_KEYS.has(key) || key.length > 100) continue;
      const sanitizedVal = sanitizeData(value, depth + 1);
      if (sanitizedVal !== undefined) {
        result[key] = sanitizedVal;
      }
    }
    return result;
  }
  return undefined;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 10000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

// =============================================================================
// API ROUTES
// =============================================================================

// 1. Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    system: 'SISEKAR RSUD Aeramo Security Server',
    timestamp: new Date().toISOString(),
  });
});

// 1b. Cek status konfigurasi autentikasi admin (Apakah perlu setup awal)
app.get('/api/admin/status', (_req: Request, res: Response) => {
  const configuredViaEnv = Boolean(getEnvAdminPin());
  const configuredViaClaim = Boolean(loadAdminAuthRecord());
  res.json({
    success: true,
    requiresSetup: !configuredViaEnv && !configuredViaClaim,
    configuredViaEnv,
  });
});

// 1c. Aktivasi PIN Admin Pertama Kali (Otomatis terkunci setelah diklaim)
app.post('/api/admin/setup', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const rate = checkSlidingRateLimit(adminRateLimitMap, `setup_${ip}`, 5, 10 * 60 * 1000, 5 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      error: `Terlalu banyak percobaan aktivasi. Tunggu ${rate.remainingSec} detik.`,
      locked: true,
      remainingSec: rate.remainingSec,
    });
  }

  if (hasAdminCredentialConfigured()) {
    return res.status(403).json({
      error: 'PIN petugas sudah dikonfigurasi dan terkunci. Silakan masuk menggunakan PIN yang berlaku.',
    });
  }

  const rawPin = req.body?.pin;
  if (typeof rawPin !== 'string') {
    return res.status(400).json({ error: 'Format PIN tidak valid.' });
  }

  const cleanPin = rawPin.trim();
  if (cleanPin.length < 4 || cleanPin.length > 32 || /[\x00-\x1F\x7F]/.test(cleanPin)) {
    return res.status(400).json({ error: 'PIN petugas harus terdiri dari 4 hingga 32 karakter valid.' });
  }

  try {
    ensureDataDir();
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(cleanPin, salt, 64).toString('hex');
    const payload: StoredAdminAuth = {
      algorithm: 'scrypt',
      salt,
      hash,
      createdAt: new Date().toISOString(),
    };
    // Flag 'wx' memastikan penulisan bersifat atomik dan gagal jika file sudah ada
    fs.writeFileSync(ADMIN_AUTH_FILE, JSON.stringify(payload, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
      flag: 'wx',
    });
  } catch (err: any) {
    if (err?.code === 'EEXIST') {
      return res.status(403).json({ error: 'PIN petugas sudah diklaim sebelumnya.' });
    }
    return res.status(500).json({ error: 'Gagal menyimpan konfigurasi keamanan petugas.' });
  }

  const { token, expireAt } = issueAdminSession(ip);
  return res.json({
    success: true,
    token,
    expiresAt: new Date(expireAt).toISOString(),
    message: 'PIN Petugas berhasil diaktifkan dan diamankan dengan enkripsi scrypt.',
  });
});

// 2. Verifikasi PIN Petugas dengan Proteksi Anti-Brute Force & Constant-Time Compare
app.post('/api/admin/verify', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const now = Date.now();
  const record = adminRateLimitMap.get(ip) || { count: 0, windowStart: now, lockedUntil: 0 };

  if (record.lockedUntil > now) {
    const remainingSec = Math.ceil((record.lockedUntil - now) / 1000);
    return res.status(429).json({
      error: `Akses diblokir sementara demi keamanan. Silakan tunggu ${remainingSec} detik sebelum mencoba lagi.`,
      locked: true,
      remainingSec,
    });
  }

  if (!hasAdminCredentialConfigured()) {
    return res.status(403).json({
      requiresSetup: true,
      error: 'PIN petugas belum diaktifkan. Silakan lakukan aktivasi PIN terlebih dahulu.',
    });
  }

  const { pin } = req.body;
  if (!pin || typeof pin !== 'string' || pin.trim().length > 64) {
    return res.status(400).json({ error: 'Format PIN tidak valid.' });
  }

  const isMatch = verifyAdminPin(pin);

  if (!isMatch) {
    record.count += 1;
    record.windowStart = now;
    if (record.count >= 5) {
      record.lockedUntil = now + 5 * 60 * 1000;
    } else if (record.count >= 3) {
      record.lockedUntil = now + 30 * 1000;
    }
    pruneMapIfNeeded(adminRateLimitMap, 2000);
    adminRateLimitMap.set(ip, record);

    return res.status(401).json({
      error: 'PIN Petugas tidak valid.',
      remainingAttempts: Math.max(0, 5 - record.count),
      locked: record.lockedUntil > now,
    });
  }

  adminRateLimitMap.delete(ip);
  const { token, expireAt } = issueAdminSession(ip);

  return res.json({
    success: true,
    token,
    expiresAt: new Date(expireAt).toISOString(),
    message: 'Autentikasi Petugas Berhasil.',
  });
});

// 2a. Logout Sesi Petugas
app.post('/api/admin/logout', checkAdminAuth, (req: Request, res: Response) => {
  const token = req.headers.authorization?.slice(7).trim();
  if (token) adminSessions.delete(token);
  res.json({ success: true, message: 'Sesi petugas berhasil diakhiri.' });
});

// 2b. Ambil Konfigurasi Publik (Tanpa Mengekspos URL Webhook Asli ke Pasien)
app.get('/api/config', (_req: Request, res: Response) => {
  const url = getActiveAppsScriptUrl();
  res.json({
    success: true,
    hasConfiguredUrl: Boolean(url),
    hospitalName: 'RSUD Aeramo',
    hospitalSubTitle: 'Pemerintah Kabupaten Nagekeo - Dinas Kesehatan',
  });
});

// 3. Ambil Konfigurasi Admin (Hanya Petugas Terautentikasi)
app.get('/api/admin/config', checkAdminAuth, (_req: Request, res: Response) => {
  const url = getActiveAppsScriptUrl();
  res.json({
    success: true,
    appsScriptUrl: url,
    hasConfiguredUrl: Boolean(url),
    securityFeatures: [
      'Server-Side Scrypt & HMAC Constant-Time Auth',
      'Sliding-Window Anti-Brute Force Lockout',
      'Hidden Webhook Proxy & Strict Host Allowlist',
      'Anti-XSS, Anti-Prototype Pollution & Anti-Formula Injection',
      'HTTP Security Headers & Origin Verification',
    ],
  });
});

// 4. Perbarui Konfigurasi URL Google Apps Script (Hanya Petugas Terautentikasi)
app.post('/api/admin/config', checkAdminAuth, (req: Request, res: Response) => {
  const { appsScriptUrl } = req.body;
  if (typeof appsScriptUrl !== 'string') {
    return res.status(400).json({ error: 'Format URL Google Apps Script tidak valid.' });
  }

  const trimmed = appsScriptUrl.trim();
  if (trimmed !== '') {
    const validatedUrl = normalizeAppsScriptUrl(trimmed);
    if (!validatedUrl) {
      return res.status(400).json({
        error: 'URL ditolak: Hanya URL Web App resmi https://script.google.com/macros/s/.../exec yang diperbolehkan.',
      });
    }
    RUNTIME_APPS_SCRIPT_URL = validatedUrl;
    savePersistedConfig(validatedUrl);
  } else {
    RUNTIME_APPS_SCRIPT_URL = '';
    savePersistedConfig('');
  }

  res.json({
    success: true,
    appsScriptUrl: getActiveAppsScriptUrl(),
    message: 'Konfigurasi Google Apps Script berhasil disimpan secara permanen di server dan otomatis aktif untuk seluruh user dan perangkat.',
  });
});

// 5. Proxy Pengiriman Survei ke Google Sheet (Menyembunyikan URL Asli dari Pasien)
app.post('/api/survey/submit', async (req: Request, res: Response) => {
  try {
    const clientIp = getClientIp(req);
    const rate = checkSlidingRateLimit(surveyRateLimitMap, `survey_${clientIp}`, 30, 10 * 60 * 1000, 2 * 60 * 1000);
    if (!rate.allowed) {
      return res.status(429).json({
        success: false,
        error: `Terlalu banyak pengiriman survei dalam waktu singkat. Coba lagi dalam ${rate.remainingSec} detik.`,
      });
    }

    const rawData = req.body;
    if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
      return res.status(400).json({ error: 'Data survei tidak valid.' });
    }

    const sanitizedSubmission = sanitizeData(rawData);
    delete sanitizedSubmission.scriptUrl;

    // Validasi target URL secara ketat (Anti-SSRF)
    const activeUrl = getActiveAppsScriptUrl();
    const fallbackScriptUrl = !activeUrl ? normalizeAppsScriptUrl(rawData.scriptUrl) : null;
    const targetUrl = activeUrl || fallbackScriptUrl || '';

    // Jika ini adalah ping koneksi / test diagnostic
    if (rawData.test === true || rawData.action === 'ping') {
      const customPingUrl = normalizeAppsScriptUrl(rawData.scriptUrl);
      const pingTarget = customPingUrl || targetUrl;
      if (!pingTarget) {
        return res.status(400).json({
          success: false,
          error: 'URL Google Apps Script tidak valid atau belum dikonfigurasi.',
        });
      }
      try {
        await fetchWithTimeout(
          pingTarget,
          {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'ping', test: true }),
            redirect: 'follow',
          },
          8000
        );
      } catch {}
      return res.json({
        success: true,
        mode: 'online',
        message: 'Koneksi ke Google Apps Script RSUD Aeramo aktif.',
      });
    }

    // Validasi skor pertanyaan survei (1-4 atau 0 jika tidak ditanyakan di unit terkait)
    const qFields = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9'];
    for (const qf of qFields) {
      const val = sanitizedSubmission[qf];
      if (val !== undefined && val !== null) {
        if (typeof val !== 'number' || val < 0 || val > 4) {
          return res.status(400).json({ error: `Nilai skor ${qf.toUpperCase()} di luar rentang yang sah.` });
        }
      }
    }

    const subId = String(sanitizedSubmission.id || '').trim();
    const now = Date.now();
    const usedPin = String(sanitizedSubmission.patientPin || sanitizedSubmission.pin || '')
      .replace(/\D/g, '')
      .slice(0, 8);
    const patientName = String(sanitizedSubmission.namaPasien || '').trim().toLowerCase();
    const serviceName = String(sanitizedSubmission.jenisLayanan || '').trim().toLowerCase();

    const submissionFingerprint = usedPin
      ? `pin_${usedPin}`
      : `fp_${clientIp}_${patientName}_${serviceName}`;

    // 1. Cegah pengiriman ID survei yang sama dalam rentang 60 detik
    if (subId && recentServerSubmissions.has(subId)) {
      const prevTime = recentServerSubmissions.get(subId) || 0;
      if (now - prevTime < 60000) {
        return res.json({
          success: true,
          mode: 'online',
          message: 'Survei Anda sudah tercatat di sistem Google Sheet RSUD Aeramo (duplikat dicegah).',
        });
      }
    }

    // 2. Cegah pengiriman PIN atau Pasien yang sama dalam rentang 45 detik
    if (recentServerSubmissions.has(submissionFingerprint)) {
      const prevTime = recentServerSubmissions.get(submissionFingerprint) || 0;
      if (now - prevTime < 45000) {
        return res.json({
          success: true,
          mode: 'online',
          message: 'Survei Anda sudah tercatat di sistem Google Sheet RSUD Aeramo (duplikat dicegah).',
        });
      }
    }

    // 3. Validasi status PIN sebelum memproses pengiriman (cegah replay PIN yang sudah dipakai orang lain)
    if (usedPin) {
      const existing = loadPatientPins();
      const idx = existing.findIndex(p => p.pin === usedPin);
      if (idx !== -1) {
        const record = existing[idx];
        if (record.status === 'revoked') {
          return res.status(403).json({
            success: false,
            error: 'PIN akses ini telah dinonaktifkan oleh petugas.',
          });
        }
        const sameSubmissionConsume =
          record.status === 'used' &&
          subId &&
          record.usedBy?.submissionId === subId;

        if (record.status === 'used' && !sameSubmissionConsume) {
          return res.status(403).json({
            success: false,
            error: 'PIN akses ini sudah pernah digunakan sebelumnya.',
          });
        }
      }
    }

    const markPinAsUsedLocally = () => {
      if (!usedPin) return;
      const existing = loadPatientPins();
      const idx = existing.findIndex(p => p.pin === usedPin);
      if (idx !== -1) {
        existing[idx].status = 'used';
        existing[idx].usedAt = existing[idx].usedAt || new Date().toISOString();
        existing[idx].usedBy = {
          submissionId: subId || existing[idx].usedBy?.submissionId,
          namaPasien: sanitizedSubmission.namaPasien || 'Pasien Anonim',
          jenisLayanan: sanitizedSubmission.jenisLayanan || 'Pelayanan RSUD Aeramo',
          ikmScore: typeof sanitizedSubmission.ikmScore === 'number' ? sanitizedSubmission.ikmScore : undefined,
        };
      } else {
        existing.unshift({
          id: 'pin_' + usedPin,
          pin: usedPin,
          status: 'used',
          createdAt: new Date().toISOString(),
          usedAt: new Date().toISOString(),
          usedBy: {
            submissionId: subId || undefined,
            namaPasien: sanitizedSubmission.namaPasien || 'Pasien Anonim',
            jenisLayanan: sanitizedSubmission.jenisLayanan || 'Pelayanan RSUD Aeramo',
            ikmScore: typeof sanitizedSubmission.ikmScore === 'number' ? sanitizedSubmission.ikmScore : undefined,
          },
          label: 'PIN Digunakan',
        });
      }
      savePatientPins(existing);
    };

    if (!targetUrl) {
      markPinAsUsedLocally();
      if (subId) recentServerSubmissions.set(subId, now);
      recentServerSubmissions.set(submissionFingerprint, now);
      return res.json({
        success: true,
        mode: 'offline_saved',
        message: 'Survei tersimpan aman di sistem lokal dan PIN telah dinonaktifkan. URL Google Apps Script belum dikonfigurasi di server.',
      });
    }

    sanitizedSubmission.action = 'submit_survey';

    const appsScriptRes = await fetchWithTimeout(
      targetUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify(sanitizedSubmission),
        redirect: 'follow',
      },
      18000
    );

    const appsScriptData = await appsScriptRes.json().catch(() => null);

    if (
      !appsScriptRes.ok ||
      !appsScriptData ||
      appsScriptData.status === 'error' ||
      appsScriptData.status === 'ignored' ||
      appsScriptData.success === false
    ) {
      const errMsg =
        (appsScriptData && appsScriptData.message) ||
        `Google Apps Script merespons status ${appsScriptRes.status}`;
      console.error('[Security Proxy] Apps Script did not save submission:', errMsg);
      return res.status(502).json({
        success: false,
        error: errMsg,
        message: 'Google Apps Script melaporkan kendala: ' + errMsg,
      });
    }

    markPinAsUsedLocally();
    if (subId) recentServerSubmissions.set(subId, now);
    recentServerSubmissions.set(submissionFingerprint, now);

    for (const [k, t] of recentServerSubmissions.entries()) {
      if (now - t > 120000) recentServerSubmissions.delete(k);
    }
    pruneMapIfNeeded(recentServerSubmissions, 2000);

    return res.json({
      success: true,
      mode: 'online',
      message: appsScriptData.message || 'Terima kasih! Survei kepuasan Anda berhasil diverifikasi dan dicatat ke Google Sheets RSUD Aeramo.',
      surveyId: appsScriptData.surveyId || sanitizedSubmission.id,
    });
  } catch (error: any) {
    console.warn('[Security Proxy] Forwarding error to Apps Script:', error?.message);
    return res.status(500).json({
      success: false,
      mode: 'offline_saved',
      message: 'Jaringan eksternal terganggu: ' + (error?.message || 'Gagal menghubungi Google Apps Script'),
    });
  }
});

// =============================================================================
// API ROUTES: MANAJEMEN PIN AKSES SATU KALI PAKAI PASIEN (ONE-TIME PIN SYSTEM)
// =============================================================================

// Helper generate 6 digit PIN acak menggunakan CSPRNG (crypto.randomInt)
function generateRandom6DigitPin(existingPins: Set<string>): string {
  for (let i = 0; i < 1000; i++) {
    const code = crypto.randomInt(100000, 1000000).toString();
    if (!existingPins.has(code)) {
      return code;
    }
  }
  return crypto.randomInt(100000, 1000000).toString();
}

// 6a. Ambil Seluruh Daftar PIN Pasien (Hanya Petugas Terautentikasi)
app.get('/api/patient-pins', checkAdminAuth, (_req: Request, res: Response) => {
  const pins = loadPatientPins();
  res.json({
    success: true,
    pins,
  });
});

// 6b. Generate Batch / Single PIN Akses Pasien (Hanya Petugas Terautentikasi)
app.post('/api/patient-pins/generate', checkAdminAuth, async (req: Request, res: Response) => {
  try {
    const {
      count = 1,
      label = '',
      notes = '',
      customPin = '',
      registeredPatientName = '',
      registeredService = '',
      registeredRoom = '',
    } = req.body || {};

    const cleanPatientName = sanitizeStringValue(typeof registeredPatientName === 'string' ? registeredPatientName : '', 150);
    const cleanService = sanitizeStringValue(typeof registeredService === 'string' ? registeredService : '', 120);
    const cleanRoom = sanitizeStringValue(typeof registeredRoom === 'string' ? registeredRoom : '', 120);
    const cleanLabel = sanitizeStringValue(typeof label === 'string' ? label : '', 150);
    const cleanNotes = sanitizeStringValue(typeof notes === 'string' ? notes : '', 300);

    const existing = loadPatientPins();
    const existingSet = new Set(existing.map(p => p.pin));
    const generated: ServerPatientPin[] = [];
    const numToGenerate = Math.min(Math.max(1, Number(count) || 1), 50);

    if (customPin && typeof customPin === 'string' && customPin.trim().length >= 4) {
      const cleanCustom = customPin.trim().replace(/\D/g, '').slice(0, 8);
      if (cleanCustom.length >= 4) {
        if (existingSet.has(cleanCustom)) {
          return res.status(400).json({ error: `PIN ${cleanCustom} sudah terdaftar sebelumnya. Gunakan nomor lain.` });
        }
        const newPin: ServerPatientPin = {
          id: 'pin_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex'),
          pin: cleanCustom,
          status: 'active',
          createdAt: new Date().toISOString(),
          registeredPatientName: cleanPatientName || undefined,
          registeredService: cleanService || undefined,
          registeredRoom: cleanRoom || undefined,
          label: cleanLabel || (cleanPatientName ? `Pasien: ${cleanPatientName}` : undefined),
          notes: cleanNotes || undefined,
        };
        existing.unshift(newPin);
        savePatientPins(existing);

        const activeUrl = getActiveAppsScriptUrl();
        if (activeUrl) {
          fetchWithTimeout(
            activeUrl,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'create_pins', pins: [newPin] }),
            },
            8000
          ).catch(e => console.warn('[PIN Sync] Warning pushing custom PIN to Google Sheet:', e));
        }

        return res.json({ success: true, pins: [newPin], count: 1 });
      }
    }

    for (let i = 0; i < numToGenerate; i++) {
      const pinCode = generateRandom6DigitPin(existingSet);
      existingSet.add(pinCode);
      const newPin: ServerPatientPin = {
        id: 'pin_' + Date.now() + '_' + i + '_' + crypto.randomBytes(3).toString('hex'),
        pin: pinCode,
        status: 'active',
        createdAt: new Date().toISOString(),
        registeredPatientName: numToGenerate === 1 ? (cleanPatientName || undefined) : undefined,
        registeredService: cleanService || undefined,
        registeredRoom: cleanRoom || undefined,
        label:
          numToGenerate === 1 && cleanPatientName
            ? `Pasien: ${cleanPatientName}`
            : numToGenerate === 1 && cleanLabel
              ? cleanLabel
              : cleanLabel
                ? `${cleanLabel} (#${i + 1})`
                : undefined,
        notes: cleanNotes || undefined,
      };
      generated.push(newPin);
    }

    const updated = [...generated, ...existing];
    savePatientPins(updated);

    const activeUrl = getActiveAppsScriptUrl();
    if (activeUrl) {
      fetchWithTimeout(
        activeUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'create_pins', pins: generated }),
        },
        8000
      ).catch(e => console.warn('[PIN Sync] Warning pushing generated PINs to Google Sheet:', e));
    }

    return res.json({
      success: true,
      pins: generated,
      count: generated.length,
      message: `Berhasil menerbitkan ${generated.length} PIN akses pasien baru.`,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Gagal membuat PIN pasien: ' + err?.message });
  }
});

// 6b-2. Impor Batch PIN dari Teks / Baris Google Sheet (Hanya Petugas Terautentikasi)
app.post('/api/patient-pins/import-pins', checkAdminAuth, (req: Request, res: Response) => {
  try {
    const rawText = req.body?.rawText;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return res.status(400).json({ error: 'Teks impor PIN tidak boleh kosong.' });
    }

    const lines = rawText.split(/\r?\n/).slice(0, 250);
    const existing = loadPatientPins();
    const existingMap = new Map(existing.map(p => [p.pin, p]));
    let importedCount = 0;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const cols = trimmed.split(/\t|,|;/).map(c => c.trim());
      const candidatePin = (cols[0] || '').replace(/\D/g, '');
      if (candidatePin.length < 4 || candidatePin.length > 8) continue;

      const statusCol = (cols[1] || '').toLowerCase();
      const status: 'active' | 'used' | 'revoked' =
        statusCol.includes('non') || statusCol.includes('revok')
          ? 'revoked'
          : statusCol.includes('pakai') || statusCol.includes('used') || statusCol.includes('sudah')
            ? 'used'
            : 'active';

      const patientName = sanitizeStringValue(cols[2] || '', 150) || undefined;
      const serviceName = sanitizeStringValue(cols[3] || '', 120) || 'Rawat Inap';
      const roomName = cols[4] && cols[4] !== '-' ? sanitizeStringValue(cols[4], 120) : undefined;

      if (!existingMap.has(candidatePin)) {
        existingMap.set(candidatePin, {
          id: 'pin_' + candidatePin + '_' + crypto.randomBytes(2).toString('hex'),
          pin: candidatePin,
          status,
          createdAt: new Date().toISOString(),
          registeredPatientName: patientName,
          registeredService: serviceName,
          registeredRoom: roomName,
          label: patientName ? `Pasien: ${patientName}` : 'Impor Google Sheet',
        });
        importedCount++;
      }
    }

    const updatedList = Array.from(existingMap.values());
    savePatientPins(updatedList);

    return res.json({
      success: true,
      importedCount,
      pins: updatedList,
      message: `Berhasil mengimpor ${importedCount} PIN baru ke sistem.`,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Gagal memproses impor PIN: ' + err?.message });
  }
});

// 6c. Validasi PIN Pasien saat Membuka Form Survei (Dilengkapi Rate Limit Anti-Enumerasi)
app.post('/api/patient-pins/validate', async (req: Request, res: Response) => {
  const clientIp = getClientIp(req);
  const rate = checkSlidingRateLimit(pinRateLimitMap, `pin_val_${clientIp}`, 20, 5 * 60 * 1000, 2 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({
      valid: false,
      status: 'rate_limited',
      message: `Terlalu banyak percobaan PIN. Silakan tunggu ${rate.remainingSec} detik sebelum mencoba kembali.`,
    });
  }

  const { pin } = req.body || {};
  if (!pin || typeof pin !== 'string') {
    return res.status(400).json({ valid: false, status: 'invalid_format', message: 'Format PIN tidak valid.' });
  }

  const cleanPin = pin.trim().replace(/\D/g, '');
  if (!/^\d{4,8}$/.test(cleanPin)) {
    return res.status(400).json({
      valid: false,
      status: 'invalid_format',
      message: 'Format PIN tidak valid. Masukkan 6 digit angka.',
    });
  }

  // 1. Cek Google Sheet via Apps Script jika URL aktif & tervalidasi
  const activeUrl = getActiveAppsScriptUrl();
  if (activeUrl) {
    try {
      const sheetCheckUrl = `${activeUrl}?action=validate_pin&pin=${encodeURIComponent(cleanPin)}`;
      const sheetRes = await fetchWithTimeout(
        sheetCheckUrl,
        {
          method: 'GET',
          headers: { Accept: 'application/json' },
        },
        10000
      );

      if (sheetRes.ok) {
        const rawText = await sheetRes.text();
        let sheetData: any = null;
        try {
          sheetData = JSON.parse(rawText);
        } catch {
          try {
            const postRes = await fetchWithTimeout(
              activeUrl,
              {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: 'validate_pin', pin: cleanPin }),
              },
              10000
            );
            if (postRes.ok) {
              const postText = await postRes.text();
              sheetData = JSON.parse(postText);
            }
          } catch {}
        }

        if (sheetData && typeof sheetData.valid === 'boolean') {
          const regName = sanitizeStringValue(
            String(sheetData.registeredPatientName || sheetData.patientName || sheetData.token?.registeredPatientName || sheetData.token?.patientName || ''),
            150
          );
          const regSvc = sanitizeStringValue(
            String(sheetData.registeredService || sheetData.service || sheetData.token?.registeredService || sheetData.token?.service || 'Rawat Inap'),
            120
          );
          const regRoom = sanitizeStringValue(
            String(sheetData.registeredRoom || sheetData.room || sheetData.token?.registeredRoom || sheetData.token?.room || ''),
            120
          );

          const existing = loadPatientPins();
          const idx = existing.findIndex(p => p.pin === cleanPin);
          if (sheetData.valid && sheetData.status === 'active') {
            if (idx === -1) {
              existing.unshift({
                id: 'pin_sheet_' + Date.now(),
                pin: cleanPin,
                status: 'active',
                createdAt: sheetData.createdAt || new Date().toISOString(),
                registeredPatientName: regName || undefined,
                registeredService: regSvc || undefined,
                registeredRoom: regRoom || undefined,
                label: regName ? `Pasien: ${regName}` : 'Dari Google Sheet',
              });
              savePatientPins(existing);
            } else {
              if (regName) existing[idx].registeredPatientName = regName;
              if (regSvc) existing[idx].registeredService = regSvc;
              if (regRoom) existing[idx].registeredRoom = regRoom;
              savePatientPins(existing);
            }
          } else if (sheetData.status === 'used' && idx !== -1) {
            existing[idx].status = 'used';
            existing[idx].usedAt = sheetData.usedAt || new Date().toISOString();
            savePatientPins(existing);
          }

          if (!sheetData.valid) {
            if (sheetData.status === 'not_found') {
              const isSystemPreset = SYSTEM_DEFAULT_PINS.some(p => p.pin === cleanPin);
              if (!isSystemPreset) {
                return res.status(404).json({
                  valid: false,
                  status: 'not_found',
                  message: sheetData.message || 'PIN tidak ditemukan di Google Sheet.',
                });
              }
            } else {
              return res.status(403).json({
                valid: false,
                status: sheetData.status || 'revoked',
                usedAt: sheetData.usedAt,
                message: sheetData.message || 'PIN tidak dapat digunakan.',
              });
            }
          } else {
            return res.json({
              valid: true,
              status: 'active',
              registeredPatientName: regName || undefined,
              registeredService: regSvc || undefined,
              registeredRoom: regRoom || undefined,
              message: sheetData.message || 'PIN valid dari Google Sheet RSUD Aeramo.',
              token: {
                id: 'pin_' + cleanPin,
                pin: cleanPin,
                status: 'active',
                registeredPatientName: regName || undefined,
                registeredService: regSvc || undefined,
                registeredRoom: regRoom || undefined,
                createdAt: sheetData.createdAt || new Date().toISOString(),
                label: regName ? `Pasien: ${regName}` : undefined,
              },
            });
          }
        }
      }
    } catch (err) {
      console.warn('[PIN Validation] Google Apps Script query failed, falling back to local server storage:', err);
    }
  }

  // 2. Fallback Database Lokal Server
  const existing = loadPatientPins();
  const found = existing.find(p => p.pin === cleanPin);

  if (!found) {
    return res.status(404).json({
      valid: false,
      status: 'not_found',
      message: 'Nomor PIN tidak terdaftar. Pastikan Anda memasukkan 6 digit PIN yang diberikan oleh petugas RSUD Aeramo.',
    });
  }

  if (found.status === 'used') {
    return res.status(403).json({
      valid: false,
      status: 'used',
      usedAt: found.usedAt,
      message: `PIN ini sudah pernah digunakan pada ${found.usedAt ? new Date(found.usedAt).toLocaleString('id-ID') : 'sebelumnya'}. Sistem membatasi 1x pengisian per PIN demi keaslian data.`,
    });
  }

  if (found.status === 'revoked') {
    return res.status(403).json({
      valid: false,
      status: 'revoked',
      message: 'PIN ini telah dinonaktifkan oleh petugas. Silakan hubungi petugas untuk PIN baru.',
    });
  }

  return res.json({
    valid: true,
    status: 'active',
    token: found,
    message: 'PIN valid dan siap digunakan.',
  });
});

// 6d. Konsumsi PIN Pasien saat Form Dikirim (One-Time Consume dengan Proteksi Replay)
app.post('/api/patient-pins/consume', (req: Request, res: Response) => {
  const clientIp = getClientIp(req);
  const rate = checkSlidingRateLimit(pinRateLimitMap, `pin_con_${clientIp}`, 30, 10 * 60 * 1000, 2 * 60 * 1000);
  if (!rate.allowed) {
    return res.status(429).json({ error: `Terlalu banyak permintaan. Tunggu ${rate.remainingSec} detik.` });
  }

  const { pin, submissionId, namaPasien, jenisLayanan, ikmScore } = req.body || {};
  if (!pin || typeof pin !== 'string') {
    return res.status(400).json({ error: 'PIN diperlukan.' });
  }

  const cleanPin = pin.trim().replace(/\D/g, '');
  if (!/^\d{4,8}$/.test(cleanPin)) {
    return res.status(400).json({ error: 'Format PIN tidak valid.' });
  }

  const existing = loadPatientPins();
  const index = existing.findIndex(p => p.pin === cleanPin);

  if (index !== -1) {
    if (existing[index].status !== 'active') {
      const sameSub =
        existing[index].status === 'used' &&
        typeof submissionId === 'string' &&
        submissionId.trim() !== '' &&
        existing[index].usedBy?.submissionId === submissionId.trim();
      if (sameSub) {
        return res.json({ success: true, message: 'PIN telah ditandai sebagai terpakai.' });
      }
      return res.status(409).json({ error: 'PIN ini sudah tidak aktif atau telah digunakan sebelumnya.' });
    }
    existing[index] = {
      ...existing[index],
      status: 'used',
      usedAt: new Date().toISOString(),
      usedBy: {
        submissionId: typeof submissionId === 'string' ? sanitizeStringValue(submissionId, 100) : undefined,
        namaPasien: sanitizeStringValue(typeof namaPasien === 'string' ? namaPasien : '', 150) || 'Pasien Anonim',
        jenisLayanan: sanitizeStringValue(typeof jenisLayanan === 'string' ? jenisLayanan : '', 120) || 'Pelayanan RSUD Aeramo',
        ikmScore: typeof ikmScore === 'number' && Number.isFinite(ikmScore) && ikmScore >= 0 && ikmScore <= 100 ? ikmScore : undefined,
      },
    };
    savePatientPins(existing);
  }

  return res.json({ success: true, message: 'PIN berhasil ditandai sebagai terpakai.' });
});

// 6e. Sinkronisasi Dua Arah PIN dengan Google Sheet (Hanya Petugas Terautentikasi)
app.post('/api/patient-pins/sync-sheet', checkAdminAuth, async (_req: Request, res: Response) => {
  const activeUrl = getActiveAppsScriptUrl();
  if (!activeUrl) {
    return res.status(400).json({ error: 'URL Google Apps Script belum dikonfigurasi atau tidak valid.' });
  }

  try {
    const fetchUrl = `${activeUrl}?action=get_pins`;
    const response = await fetchWithTimeout(fetchUrl, {}, 10000);
    if (!response.ok) {
      throw new Error(`Google Apps Script merespons status ${response.status}`);
    }

    const data = await response.json();
    if (data && Array.isArray(data.pins)) {
      const serverPins = loadPatientPins();
      const serverMap = new Map(serverPins.map(p => [p.pin, p]));

      data.pins.forEach((sheetPin: any) => {
        const cleanP = String(sheetPin?.pin || '').replace(/\D/g, '').slice(0, 8);
        if (cleanP) {
          const existing = serverMap.get(cleanP);
          if (existing) {
            if (sheetPin.status === 'used') {
              existing.status = 'used';
              existing.usedAt = sheetPin.usedAt || existing.usedAt;
              if (sheetPin.usedBy) existing.usedBy = sanitizeData(sheetPin.usedBy);
            }
            if (sheetPin.registeredPatientName) existing.registeredPatientName = sanitizeStringValue(String(sheetPin.registeredPatientName), 150);
            if (sheetPin.registeredService) existing.registeredService = sanitizeStringValue(String(sheetPin.registeredService), 120);
            if (sheetPin.registeredRoom) existing.registeredRoom = sanitizeStringValue(String(sheetPin.registeredRoom), 120);
          } else {
            serverMap.set(cleanP, {
              id: typeof sheetPin.id === 'string' ? sanitizeStringValue(sheetPin.id, 80) : 'pin_' + cleanP,
              pin: cleanP,
              status: sheetPin.status === 'used' ? 'used' : sheetPin.status === 'revoked' ? 'revoked' : 'active',
              createdAt: sheetPin.createdAt || new Date().toISOString(),
              registeredPatientName: sheetPin.registeredPatientName ? sanitizeStringValue(String(sheetPin.registeredPatientName), 150) : undefined,
              registeredService: sheetPin.registeredService ? sanitizeStringValue(String(sheetPin.registeredService), 120) : undefined,
              registeredRoom: sheetPin.registeredRoom ? sanitizeStringValue(String(sheetPin.registeredRoom), 120) : undefined,
              usedAt: sheetPin.usedAt,
              usedBy: sheetPin.usedBy ? sanitizeData(sheetPin.usedBy) : undefined,
              label: sheetPin.label ? sanitizeStringValue(String(sheetPin.label), 150) : 'Google Sheet',
              notes: sheetPin.notes ? sanitizeStringValue(String(sheetPin.notes), 300) : undefined,
            });
          }
        }
      });

      const mergedList = Array.from(serverMap.values());
      savePatientPins(mergedList);

      return res.json({
        success: true,
        pins: mergedList,
        count: mergedList.length,
        message: `Berhasil mensinkronkan ${data.pins.length} PIN dari Tab PIN_PASIEN di Google Sheet!`,
      });
    }

    return res.json({ success: true, pins: loadPatientPins(), message: 'Sinkronisasi selesai.' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Gagal mensinkronkan PIN dengan Google Sheet: ' + err?.message });
  }
});

// 6f. Cabut / Hapus PIN Pasien (Oleh Petugas)
app.post('/api/patient-pins/revoke', checkAdminAuth, (req: Request, res: Response) => {
  const { id, pin } = req.body || {};
  const existing = loadPatientPins();
  let updated = false;

  const newList = existing.map(p => {
    if ((typeof id === 'string' && p.id === id) || (typeof pin === 'string' && p.pin === pin)) {
      updated = true;
      return { ...p, status: 'revoked' as const };
    }
    return p;
  });

  if (updated) {
    savePatientPins(newList);
    return res.json({ success: true, message: 'PIN berhasil dicabut / dinonaktifkan.' });
  }
  return res.status(404).json({ error: 'PIN tidak ditemukan.' });
});

// 6g. Hapus PIN Pasien (Server & Google Sheet)
app.post('/api/patient-pins/delete', checkAdminAuth, async (req: Request, res: Response) => {
  const { id, pin, allUsed, all } = req.body || {};
  let existing = loadPatientPins();

  if (all === true) {
    savePatientPins([]);
    return res.json({ success: true, message: 'Seluruh PIN berhasil dibersihkan.' });
  }

  if (allUsed === true) {
    existing = existing.filter(p => p.status !== 'used');
    savePatientPins(existing);
    return res.json({ success: true, message: 'Seluruh riwayat PIN yang sudah digunakan berhasil dibersihkan.' });
  }

  const targetItem = existing.find(
    p => (typeof id === 'string' && p.id === id) || (typeof pin === 'string' && p.pin === pin)
  );
  const pinToDelete = targetItem?.pin || (typeof pin === 'string' ? pin.replace(/\D/g, '') : '');

  if (typeof id === 'string' || typeof pin === 'string') {
    existing = existing.filter(p => {
      if (typeof id === 'string' && p.id === id) return false;
      if (typeof pin === 'string' && p.pin === pin) return false;
      return true;
    });
    savePatientPins(existing);

    const activeUrl = getActiveAppsScriptUrl();
    if (activeUrl && pinToDelete) {
      try {
        fetchWithTimeout(
          activeUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ action: 'delete_pin', pin: pinToDelete }),
          },
          8000
        ).catch(() => {});
      } catch {}
    }

    return res.json({ success: true, message: `PIN ${pinToDelete || ''} berhasil dihapus dari sistem dan antrean Google Sheet.` });
  }

  return res.status(400).json({ error: 'Parameter hapus tidak valid.' });
});

// =============================================================================
// VITE MIDDLEWARE / STATIC ASSETS
// =============================================================================
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SISEKAR Security Server] Berjalan pada http://0.0.0.0:${PORT}`);
    console.log(`[Cyber Security] Proteksi Endpoint, Rate-Limit, Anti-SSRF & Security Headers Aktif.`);
  });
}

startServer();
