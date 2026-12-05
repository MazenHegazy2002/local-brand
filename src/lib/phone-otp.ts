import crypto from 'crypto';
import { redis } from '@/lib/redis';

const OTP_TTL_SEC = 300; // 5 minutes
const COOLDOWN_SEC = 60;
const HOURLY_LIMIT = 5;
const MAX_VERIFY_ATTEMPTS = 5;
const PENDING_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes

interface OtpRecord {
  hash: string;
  phone: string;
  attempts: number;
}

export type OtpChannel = 'whatsapp' | 'sms';

// In-memory safety net if Redis/DB cache fallback is unavailable in tests or local dev.
const memStore = new Map<string, { value: string; expiresAt: number }>();

async function kvGet(key: string): Promise<string | null> {
  try {
    const val = await redis.get(key);
    if (val !== null) return val;
  } catch {
    // Fall back to in-memory map
  }
  const local = memStore.get(key);
  if (!local) return null;
  if (local.expiresAt < Date.now()) {
    memStore.delete(key);
    return null;
  }
  return local.value;
}

async function kvSetEx(key: string, ttlSec: number, value: string): Promise<void> {
  memStore.set(key, { value, expiresAt: Date.now() + ttlSec * 1000 });
  try {
    await redis.set(key, value, 'EX', ttlSec);
  } catch {
    // Kept in memStore
  }
}

async function kvDel(key: string): Promise<void> {
  memStore.delete(key);
  try {
    await redis.del(key);
  } catch {
    // Deleted from memStore
  }
}

async function kvIncrWithExpiry(key: string, ttlSec: number): Promise<number> {
  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, ttlSec);
    }
    return count;
  } catch {
    const now = Date.now();
    const existing = memStore.get(key);
    if (!existing || existing.expiresAt < now) {
      memStore.set(key, { value: '1', expiresAt: now + ttlSec * 1000 });
      return 1;
    }
    const next = (parseInt(existing.value, 10) || 0) + 1;
    memStore.set(key, { value: String(next), expiresAt: existing.expiresAt });
    return next;
  }
}

async function kvTtl(key: string): Promise<number> {
  try {
    const t = await redis.ttl(key);
    if (t > 0) return t;
  } catch {
    // Fall back to memStore
  }
  const local = memStore.get(key);
  if (!local) return 0;
  return Math.max(0, Math.ceil((local.expiresAt - Date.now()) / 1000));
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function getPendingSecret(): string {
  return process.env.NEXTAUTH_SECRET || 'dev-secret';
}

/**
 * Normalizes Egyptian and international phone numbers to E.164 (+...).
 * Returns null if the input is invalid.
 */
export function normalizePhoneNumber(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;

  // Strip optional leading '+' or '00' to inspect raw digits cleanly
  let digits = cleaned;
  let hadPlus = false;
  if (digits.startsWith('+')) {
    hadPlus = true;
    digits = digits.slice(1);
  } else if (digits.startsWith('00')) {
    hadPlus = true;
    digits = digits.slice(2);
  }

  if (!/^\d+$/.test(digits)) return null;

  // Egyptian mobile formats
  if (/^01[0125]\d{8}$/.test(digits)) {
    return `+20${digits.slice(1)}`;
  }
  if (/^1[0125]\d{8}$/.test(digits)) {
    return `+20${digits}`;
  }
  if (/^2001[0125]\d{8}$/.test(digits)) {
    return `+20${digits.slice(3)}`;
  }
  if (/^201[0125]\d{8}$/.test(digits)) {
    return `+${digits}`;
  }

  // Reject malformed Egyptian numbers (e.g. +2019..., +2010123)
  if (digits.startsWith('20')) {
    return null;
  }

  // International E.164 (+[1-9]\d{9,14} -> 10 to 15 digits total)
  if (hadPlus && /^[1-9]\d{9,14}$/.test(digits)) {
    return `+${digits}`;
  }

  return null;
}

/** Formats an E.164 phone number into a WAHA WhatsApp chatId. */
export function formatPhoneForWhatsApp(e164: string): string {
  return `${e164.replace(/^\+/, '')}@c.us`;
}

/**
 * App Store / Play review: one test number (REVIEW_TEST_PHONE) gets a fixed code
 * (REVIEW_TEST_CODE) instead of a WhatsApp message, and may be shared by several
 * accounts. Unset both variables to switch it off.
 */
function reviewTestCode(): string | null {
  const code = (process.env.REVIEW_TEST_CODE || '').trim();
  return /^\d{6}$/.test(code) ? code : null;
}

export function isReviewTestPhone(phone: string | null | undefined): boolean {
  const raw = process.env.REVIEW_TEST_PHONE;
  if (!phone || !raw || !reviewTestCode()) return false;
  return normalizePhoneNumber(raw) === phone;
}

/**
 * Generates and stores a 6-digit OTP in Redis with cooldown and hourly abuse caps.
 */
export async function createPhoneOtp(
  userId: string,
  phone: string,
  opts?: { skipCooldown?: boolean }
): Promise<
  | { ok: true; code: string; expiresIn: number }
  | { ok: false; error: string; retryAfterSec?: number }
> {
  if (isReviewTestPhone(phone)) {
    const code = reviewTestCode()!;
    const record: OtpRecord = { hash: sha256Hex(code), phone, attempts: 0 };
    await kvSetEx(`phone_otp:${userId}`, OTP_TTL_SEC, JSON.stringify(record));
    return { ok: true, code, expiresIn: OTP_TTL_SEC };
  }

  const cdKey = `phone_otp:cd:${phone}`;
  if (!opts?.skipCooldown) {
    const activeCd = await kvGet(cdKey);
    if (activeCd) {
      const retryAfterSec = (await kvTtl(cdKey)) || COOLDOWN_SEC;
      return {
        ok: false,
        error: `Please wait ${retryAfterSec} seconds before requesting a new code.`,
        retryAfterSec,
      };
    }
  }

  const hrKey = `phone_otp:hr:${phone}`;
  const hourlyCount = await kvIncrWithExpiry(hrKey, 3600);
  if (hourlyCount > HOURLY_LIMIT) {
    return {
      ok: false,
      error: 'Too many verification codes sent to this number. Please try again in an hour.',
      retryAfterSec: (await kvTtl(hrKey)) || 3600,
    };
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const record: OtpRecord = {
    hash: sha256Hex(code),
    phone,
    attempts: 0,
  };

  await kvSetEx(`phone_otp:${userId}`, OTP_TTL_SEC, JSON.stringify(record));
  await kvSetEx(cdKey, COOLDOWN_SEC, '1');

  return { ok: true, code, expiresIn: OTP_TTL_SEC };
}

/**
 * Verifies a 6-digit OTP for a user using timing-safe comparison and max-attempt lockout.
 */
export async function verifyPhoneOtp(
  userId: string,
  code: string
): Promise<{ ok: true; phone: string } | { ok: false; error: string }> {
  const trimmed = String(code ?? '').trim();
  if (!/^\d{6}$/.test(trimmed)) {
    return { ok: false, error: 'Please enter the 6-digit verification code.' };
  }

  const key = `phone_otp:${userId}`;
  const raw = await kvGet(key);
  if (!raw) {
    return {
      ok: false,
      error: 'Verification code expired or not requested. Please request a new code.',
    };
  }

  let record: OtpRecord;
  try {
    record = JSON.parse(raw) as OtpRecord;
  } catch {
    await kvDel(key);
    return { ok: false, error: 'Invalid verification state. Please request a new code.' };
  }

  const candidateBuf = Buffer.from(sha256Hex(trimmed), 'utf8');
  const expectedBuf = Buffer.from(record.hash, 'utf8');
  const matches =
    candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf);

  if (matches) {
    await kvDel(key);
    return { ok: true, phone: record.phone };
  }

  record.attempts += 1;
  if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
    await kvDel(key);
    return { ok: false, error: 'Too many wrong attempts. Please request a new code.' };
  }

  const remainingTtl = (await kvTtl(key)) || OTP_TTL_SEC;
  await kvSetEx(key, Math.max(remainingTtl, 30), JSON.stringify(record));
  return {
    ok: false,
    error: `Incorrect code. ${MAX_VERIFY_ATTEMPTS - record.attempts} attempts remaining.`,
  };
}

/** Creates a 15-minute HMAC-SHA256 token so newly signed-up users can verify their phone before signing in. */
export function createPendingPhoneToken(userId: string): string {
  const exp = Date.now() + PENDING_TOKEN_TTL_MS;
  const payload = `${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', getPendingSecret()).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

/** Validates a pending phone token and returns its userId, or null if invalid/expired. */
export function verifyPendingPhoneToken(token: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  const [userId, expStr, sig] = parts;
  if (!userId || !expStr || !sig) return null;

  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return null;

  const expectedSig = crypto
    .createHmac('sha256', getPendingSecret())
    .update(`${userId}.${expStr}`)
    .digest('hex');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  return userId;
}

async function sendViaWaha(phone: string, code: string): Promise<{ ok: boolean; error?: string }> {
  const wahaUrl = process.env.WAHA_URL?.trim();
  if (!wahaUrl) return { ok: false, error: 'WAHA_URL is not configured' };

  const apiKey = process.env.WAHA_API_KEY?.trim();
  const session = process.env.WAHA_SESSION?.trim() || 'default';
  const endpoint = `${wahaUrl.replace(/\/$/, '')}/api/sendText`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { 'X-Api-Key': apiKey } : {}),
      },
      body: JSON.stringify({
        session,
        chatId: formatPhoneForWhatsApp(phone),
        text: `Your Brandyy activation code is: *${code}*\n\nValid for 5 minutes. Do not share this code.`,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, error: `WAHA HTTP ${res.status}: ${text.slice(0, 120)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'WAHA request failed' };
  }
}

async function sendViaSmsGateway(
  phone: string,
  code: string
): Promise<{ ok: boolean; error?: string }> {
  const smsUrl = process.env.SMS_GATEWAY_URL?.trim();
  if (!smsUrl) return { ok: false, error: 'SMS_GATEWAY_URL is not configured' };

  const username = process.env.SMS_GATEWAY_USERNAME?.trim() || '';
  const password = process.env.SMS_GATEWAY_PASSWORD?.trim() || '';
  const basicAuth = Buffer.from(`${username}:${password}`).toString('base64');

  try {
    const res = await fetch(smsUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${basicAuth}`,
      },
      body: JSON.stringify({
        textMessage: { text: `Your Brandyy activation code is: ${code} (valid 5 min)` },
        phoneNumbers: [phone],
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, error: `SMS Gateway HTTP ${res.status}: ${text.slice(0, 120)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'SMS Gateway request failed' };
  }
}

/**
 * Sends a 6-digit activation code via WAHA (WhatsApp) and/or Android SMS Gateway.
 * When preferredChannel is 'whatsapp', automatically falls back to SMS if WAHA fails.
 */
export async function sendPhoneOtpMessage(
  phone: string,
  code: string,
  preferredChannel: OtpChannel = 'whatsapp',
  opts?: { allowTestNetwork?: boolean }
): Promise<{ sent: boolean; channel: OtpChannel | 'none'; error?: string }> {
  if (process.env.NODE_ENV === 'test' && !opts?.allowTestNetwork) {
    return { sent: false, channel: 'none', error: 'Test environment' };
  }

  if (preferredChannel === 'sms') {
    const smsRes = await sendViaSmsGateway(phone, code);
    if (smsRes.ok) return { sent: true, channel: 'sms' };
    return { sent: false, channel: 'none', error: smsRes.error };
  }

  const wahaRes = await sendViaWaha(phone, code);
  if (wahaRes.ok) return { sent: true, channel: 'whatsapp' };

  // Automatic fallback to Android SMS Gateway if configured
  if (process.env.SMS_GATEWAY_URL?.trim()) {
    const smsRes = await sendViaSmsGateway(phone, code);
    if (smsRes.ok) return { sent: true, channel: 'sms' };
    return {
      sent: false,
      channel: 'none',
      error: `WhatsApp failed (${wahaRes.error}); SMS fallback failed (${smsRes.error})`,
    };
  }

  return { sent: false, channel: 'none', error: wahaRes.error };
}
