/**
 * Runs once when the server starts (Next.js instrumentation hook).
 *
 * A deploy restarts the app container, which kills any email still being sent,
 * so new-order alerts that never went out are re-sent from here.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs' && process.env.NODE_ENV === 'production') {
    const { startOrderAdminAlertCatchUp } = await import('./lib/order-admin-alert');
    startOrderAdminAlertCatchUp();
  }
}
