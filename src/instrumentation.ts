/**
 * Runs once when the server starts (Next.js instrumentation hook).
 *
 * A deploy restarts the app container, which kills any email still being sent,
 * so new-order alerts that never went out are re-sent from here.
 * It also sends the owner one mail check email after each start.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'production') {
    const { startOrderAdminAlertCatchUp } = await import('./lib/order-admin-alert');
    startOrderAdminAlertCatchUp();
    const { startEmailSelfTest } = await import('./lib/email-self-test');
    startEmailSelfTest();
  }
}
