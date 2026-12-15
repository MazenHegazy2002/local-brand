import { sendEmailDetailed, emailErrorCode } from './email';

/** Where the store's own mail check goes after each restart. */
const SELF_TEST_TO = 'mazenhegazy6@gmail.com';

const store = globalThis as unknown as {
  __brandyyEmailSelfTest?: {
    at: string;
    ok: boolean;
    provider: string;
    code?: string;
  };
  __brandyyEmailSelfTestStarted?: boolean;
};

export function getEmailSelfTest() {
  return store.__brandyyEmailSelfTest ? { ...store.__brandyyEmailSelfTest } : null;
}

/**
 * The mail check is off unless EMAIL_SELF_TEST is set to "on" (or "1"/"true")
 * in the server's environment. It never runs on Vercel: there every cold start
 * is a "restart", so it would email the owner again and again.
 */
export function emailSelfTestEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.VERCEL) return false;
  return /^(on|1|true|yes)$/i.test((env.EMAIL_SELF_TEST || '').trim());
}

/**
 * When turned on, about 90 seconds after the server starts, send one short
 * email to the store owner. If it arrives, store mail works; if not,
 * /api/health shows the failure code (for example ETIMEDOUT, EAUTH or
 * ECONNREFUSED) so the cause can be found without logging in to the server.
 * /api/health still shows the last real send result when this is off.
 */
export function startEmailSelfTest() {
  if (!emailSelfTestEnabled()) return;
  if (store.__brandyyEmailSelfTestStarted) return;
  store.__brandyyEmailSelfTestStarted = true;

  setTimeout(async () => {
    const at = new Date();
    try {
      const result = await sendEmailDetailed({
        to: SELF_TEST_TO,
        subject: '[Brandyy] Mail check after restart',
        html: `<p>This is an automatic check from brandyy.shop.</p>
<p>The store restarted and sent this email at ${at.toISOString()} (UTC).
If you are reading it, store emails reach your inbox.</p>`,
      });
      store.__brandyyEmailSelfTest = {
        at: at.toISOString(),
        ok: result.ok,
        provider: result.provider,
        code: result.ok ? undefined : result.code || 'UNKNOWN',
      };
      if (result.ok) {
        console.log(`[email-self-test] sent via ${result.provider}`);
      } else {
        console.error(
          `[email-self-test] failed via ${result.provider} (${result.code}): ${result.error}`,
        );
      }
    } catch (err) {
      store.__brandyyEmailSelfTest = {
        at: at.toISOString(),
        ok: false,
        provider: 'none',
        code: emailErrorCode(err),
      };
      console.error('[email-self-test] crashed:', (err as Error).message);
    }
  }, 90_000);
}
