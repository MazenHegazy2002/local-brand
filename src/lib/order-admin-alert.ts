import { prisma } from '@/lib/prisma';

/**
 * Emails the admins about one new order, unless they were already told.
 * Marks the order only after the email went out, so a restart or a mail
 * server outage leaves it for sendMissedOrderAdminAlerts. Never throws.
 */
export async function sendOrderAdminAlertOnce(orderId: string): Promise<boolean> {
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        adminAlertedAt: true,
        totalAmount: true,
        paymentMethod: true,
        guestEmail: true,
        shippingAddressSnapshot: true,
        user: { select: { email: true } },
        _count: { select: { items: true } },
      },
    });
    if (!order || order.adminAlertedAt) return false;

    let address: { fullName?: string; street?: string; city?: string } = {};
    try {
      address = JSON.parse(order.shippingAddressSnapshot) || {};
    } catch {}

    const { notifyAdminNewOrder } = await import('@/lib/admin-registration-alerts');
    const sent = await notifyAdminNewOrder({
      orderId: order.id,
      totalAmount: order.totalAmount,
      paymentMethod: order.paymentMethod,
      customerName: address.fullName || 'Customer',
      customerEmail: order.user?.email || order.guestEmail || 'Guest',
      itemCount: order._count.items,
      shippingAddress: `${address.street || ''}, ${address.city || ''}`,
    });
    if (!sent) return false;

    await prisma.order.updateMany({
      where: { id: order.id, adminAlertedAt: null },
      data: { adminAlertedAt: new Date() },
    });
    return true;
  } catch (err) {
    console.error(`[admin-alerts] New order alert for ${orderId} failed:`, err);
    return false;
  }
}

/** Orders younger than this are still being alerted by the request that made them. */
const IN_FLIGHT_MS = 10 * 60 * 1000;
/** Orders older than this are not worth an alert any more. */
const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

let running = false;

/**
 * Sends the new-order alerts that never went out, oldest first. Runs when the
 * server starts and every 15 minutes (see startOrderAdminAlertCatchUp).
 * Pass startedAt on boot: orders placed before the server started can't
 * still be in flight, because the process that took them is gone.
 */
export async function sendMissedOrderAdminAlerts(opts: { startedAt?: Date } = {}): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const now = Date.now();
    const cutoff = opts.startedAt ?? new Date(now - IN_FLIGHT_MS);
    const missed = await prisma.order.findMany({
      where: {
        adminAlertedAt: null,
        createdAt: { gte: new Date(now - MAX_AGE_MS), lt: cutoff },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take: 20,
    });

    let sent = 0;
    for (const { id } of missed) {
      if (await sendOrderAdminAlertOnce(id)) sent++;
    }
    if (missed.length) {
      console.log(`[admin-alerts] Missed new-order alerts: ${sent} of ${missed.length} sent`);
    }
    return sent;
  } catch (err) {
    console.error('[admin-alerts] Checking for missed new-order alerts failed:', err);
    return 0;
  } finally {
    running = false;
  }
}

/**
 * Starts the catch-up: once a minute after the server starts (after the
 * deploy's database migrations have run), then every 15 minutes.
 */
export function startOrderAdminAlertCatchUp(): void {
  const startedAt = new Date();
  setTimeout(() => void sendMissedOrderAdminAlerts({ startedAt }), 60_000);
  setInterval(() => void sendMissedOrderAdminAlerts(), 15 * 60_000);
}
