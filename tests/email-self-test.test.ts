/**
 * @jest-environment node
 *
 * The "mail check after restart" email is off by default and never runs on Vercel.
 */

import { describe, it, expect } from '@jest/globals';

jest.mock('@/lib/email', () => ({
  sendEmailDetailed: jest.fn(),
  emailErrorCode: jest.fn(),
}));

import { emailSelfTestEnabled } from '@/lib/email-self-test';

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe('emailSelfTestEnabled', () => {
  it('is off when EMAIL_SELF_TEST is not set', () => {
    expect(emailSelfTestEnabled(env({}))).toBe(false);
  });

  it('is on when EMAIL_SELF_TEST=on', () => {
    expect(emailSelfTestEnabled(env({ EMAIL_SELF_TEST: 'on' }))).toBe(true);
    expect(emailSelfTestEnabled(env({ EMAIL_SELF_TEST: 'true' }))).toBe(true);
  });

  it('stays off for other values', () => {
    expect(emailSelfTestEnabled(env({ EMAIL_SELF_TEST: 'off' }))).toBe(false);
  });

  it('never runs on Vercel, even when turned on', () => {
    expect(
      emailSelfTestEnabled(env({ EMAIL_SELF_TEST: 'on', VERCEL: '1' })),
    ).toBe(false);
  });
});
