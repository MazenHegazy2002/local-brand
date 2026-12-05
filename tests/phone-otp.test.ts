/**
 * @jest-environment node
 */

import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';

const store = new Map<string, { value: string; expiresAt: number }>();

jest.mock('@/lib/redis', () => ({
  redis: {
    get: jest.fn(async (key: string) => {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt < Date.now()) {
        store.delete(key);
        return null;
      }
      return entry.value;
    }),
    set: jest.fn(async (key: string, value: string, _ex?: string, ttlSec?: number) => {
      const ttl = typeof ttlSec === 'number' ? ttlSec * 1000 : 300_000;
      store.set(key, { value, expiresAt: Date.now() + ttl });
      return 'OK';
    }),
    del: jest.fn(async (...keys: string[]) => {
      let count = 0;
      for (const k of keys) {
        if (store.delete(k)) count += 1;
      }
      return count;
    }),
    incr: jest.fn(async (key: string) => {
      const existing = store.get(key);
      const next = existing ? (parseInt(existing.value, 10) || 0) + 1 : 1;
      store.set(key, {
        value: String(next),
        expiresAt: existing ? existing.expiresAt : Date.now() + 3600_000,
      });
      return next;
    }),
    expire: jest.fn(async (key: string, ttlSec: number) => {
      const existing = store.get(key);
      if (!existing) return 0;
      existing.expiresAt = Date.now() + ttlSec * 1000;
      return 1;
    }),
    ttl: jest.fn(async (key: string) => {
      const entry = store.get(key);
      if (!entry) return -2;
      return Math.max(1, Math.ceil((entry.expiresAt - Date.now()) / 1000));
    }),
  },
}));

import {
  normalizePhoneNumber,
  formatPhoneForWhatsApp,
  createPhoneOtp,
  verifyPhoneOtp,
  createPendingPhoneToken,
  verifyPendingPhoneToken,
  sendPhoneOtpMessage,
  isReviewTestPhone,
} from '@/lib/phone-otp';

describe('normalizePhoneNumber', () => {
  it('normalizes Egyptian mobile formats to +201...', () => {
    expect(normalizePhoneNumber('01012345678')).toBe('+201012345678');
    expect(normalizePhoneNumber('011 2345 6789')).toBe('+201123456789');
    expect(normalizePhoneNumber('012-3456-7890')).toBe('+201234567890');
    expect(normalizePhoneNumber('01555555555')).toBe('+201555555555');
    expect(normalizePhoneNumber('1012345678')).toBe('+201012345678');
    expect(normalizePhoneNumber('+201012345678')).toBe('+201012345678');
    expect(normalizePhoneNumber('00201012345678')).toBe('+201012345678');
    expect(normalizePhoneNumber('+20 01012345678')).toBe('+201012345678');
  });

  it('accepts valid international E.164 numbers and rejects invalid ones', () => {
    expect(normalizePhoneNumber('+971501234567')).toBe('+971501234567');
    expect(normalizePhoneNumber('00966501234567')).toBe('+966501234567');
    expect(normalizePhoneNumber('')).toBeNull();
    expect(normalizePhoneNumber('12345')).toBeNull();
    expect(normalizePhoneNumber('+201912345678')).toBeNull();
    expect(normalizePhoneNumber('abc')).toBeNull();
  });

  it('formats WAHA chatId cleanly', () => {
    expect(formatPhoneForWhatsApp('+201012345678')).toBe('201012345678@c.us');
  });
});

describe('createPhoneOtp & verifyPhoneOtp', () => {
  beforeEach(() => {
    store.clear();
  });

  it('generates a 6-digit OTP, enforces 60s cooldown, and verifies once', async () => {
    const created = await createPhoneOtp('user-1', '+201012345678');
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.code).toMatch(/^\d{6}$/);

    // Immediate second request triggers 60s cooldown
    const blocked = await createPhoneOtp('user-1', '+201012345678');
    expect(blocked.ok).toBe(false);

    const verified = await verifyPhoneOtp('user-1', created.code);
    expect(verified).toEqual({ ok: true, phone: '+201012345678' });

    // Code is single-use
    const replay = await verifyPhoneOtp('user-1', created.code);
    expect(replay.ok).toBe(false);
  });

  it('locks out OTP after 5 wrong attempts', async () => {
    const created = await createPhoneOtp('user-2', '+201112345678');
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const wrongCode = created.code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) {
      const attempt = await verifyPhoneOtp('user-2', wrongCode);
      expect(attempt.ok).toBe(false);
    }

    const fifth = await verifyPhoneOtp('user-2', wrongCode);
    expect(fifth.ok).toBe(false);

    // Even the real code should now fail because OTP was invalidated
    const afterLockout = await verifyPhoneOtp('user-2', created.code);
    expect(afterLockout.ok).toBe(false);
  });
});

describe('pendingPhoneToken', () => {
  it('signs and verifies valid tokens and rejects tampered ones', () => {
    const token = createPendingPhoneToken('user-abc');
    expect(verifyPendingPhoneToken(token)).toBe('user-abc');

    const parts = token.split('.');
    expect(verifyPendingPhoneToken(`${parts[0]}.${parts[1]}.deadbeef`)).toBeNull();
    expect(verifyPendingPhoneToken('invalid-token')).toBeNull();
  });
});

describe('sendPhoneOtpMessage', () => {
  const origEnv = { ...process.env };
  const origFetch = global.fetch;

  beforeEach(() => {
    process.env.WAHA_URL = 'http://waha:3000';
    process.env.WAHA_API_KEY = 'secret-waha-key';
    process.env.WAHA_SESSION = 'default';
    process.env.SMS_GATEWAY_URL = 'https://api.sms-gate.app/3rdparty/v1/message';
    process.env.SMS_GATEWAY_USERNAME = 'brandyy';
    process.env.SMS_GATEWAY_PASSWORD = 'pw';
  });

  afterEach(() => {
    process.env = { ...origEnv };
    global.fetch = origFetch;
  });

  it('sends via WAHA WhatsApp when healthy', async () => {
    const mockFetch = jest.fn<typeof fetch>(async () => new Response('{}', { status: 201 }));
    global.fetch = mockFetch;

    const res = await sendPhoneOtpMessage('+201012345678', '654321', 'whatsapp', {
      allowTestNetwork: true,
    });
    expect(res).toEqual({ sent: true, channel: 'whatsapp' });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('http://waha:3000/api/sendText');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      session: 'default',
      chatId: '201012345678@c.us',
    });
  });

  it('falls back to Android SMS Gateway automatically if WAHA fails', async () => {
    const mockFetch = jest
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('WAHA offline', { status: 503 }))
      .mockResolvedValueOnce(new Response('{}', { status: 202 }));
    global.fetch = mockFetch;

    const res = await sendPhoneOtpMessage('+201012345678', '654321', 'whatsapp', {
      allowTestNetwork: true,
    });
    expect(res).toEqual({ sent: true, channel: 'sms' });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[1][0]).toBe('https://api.sms-gate.app/3rdparty/v1/message');
  });

  it('sends directly via SMS when sms channel is requested', async () => {
    const mockFetch = jest.fn<typeof fetch>(async () => new Response('{}', { status: 200 }));
    global.fetch = mockFetch;

    const res = await sendPhoneOtpMessage('+201012345678', '654321', 'sms', {
      allowTestNetwork: true,
    });
    expect(res).toEqual({ sent: true, channel: 'sms' });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe('https://api.sms-gate.app/3rdparty/v1/message');
  });
});

describe('review test number', () => {
  const env = { ...process.env };
  beforeEach(() => {
    store.clear();
    process.env.REVIEW_TEST_PHONE = '01000000000';
    process.env.REVIEW_TEST_CODE = '246810';
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('matches only the configured number, and only when a code is set', () => {
    expect(isReviewTestPhone('+201000000000')).toBe(true);
    expect(isReviewTestPhone('+201012345678')).toBe(false);
    delete process.env.REVIEW_TEST_CODE;
    expect(isReviewTestPhone('+201000000000')).toBe(false);
  });

  it('issues the fixed code with no cooldown, for any number of accounts', async () => {
    for (const userId of ['reviewer-a', 'reviewer-a', 'reviewer-b']) {
      const res = await createPhoneOtp(userId, '+201000000000');
      expect(res).toEqual({ ok: true, code: '246810', expiresIn: expect.any(Number) });
    }
    expect(await verifyPhoneOtp('reviewer-b', '246810')).toEqual({
      ok: true,
      phone: '+201000000000',
    });
  });

  it('keeps normal numbers on random codes', async () => {
    const res = await createPhoneOtp('user-1', '+201012345678');
    expect(res.ok && res.code).not.toBe('246810');
  });
});
