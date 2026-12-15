/**
 * Runs once when the server starts (Next.js instrumentation hook).
 *
 * A deploy restarts the app container, which kills any email still being sent,
 * so new-order alerts that never went out are re-sent from here.
 * It can also send the owner a mail check email after each start, but only when
 * EMAIL_SELF_TEST=on is set (off by default).
 */
export async function register() {
  // The store runs on the VPS. A Vercel copy of the same code must not send
  // owner emails or re-send order alerts on each cold start.
  if (process.env.VERCEL) return;
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'production') {
    const { startOrderAdminAlertCatchUp } = await import('./lib/order-admin-alert');
    startOrderAdminAlertCatchUp();
    const { startEmailSelfTest } = await import('./lib/email-self-test');
    startEmailSelfTest();
  }
}
