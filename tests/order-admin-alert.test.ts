/**
 * @jest-environment node
 */
import { describe, it, expect, beforeEach } from '@jest/globals';

jest.mock('@/lib/admin-registration-alerts', () => ({ notifyAdminNewOrder: jest.fn() }));

import { prisma } from '@/lib/prisma';
import { sendOrderAdminAlertOnce, sendMissedOrderAdminAlerts } from '@/lib/order-admin-alert';

type MockFn = jest.Mock<any>;
const order = (prisma as unknown as {
  order: { findUnique: MockFn; findMany: MockFn; updateMany: MockFn };
}).order;
// Read the mock from the registry, so it is the same function the module under test gets.
const notify = jest.requireMock<{ notifyAdminNewOrder: MockFn }>(
  '@/lib/admin-registration-alerts'
).notifyAdminNewOrder;

const pending = {
  id: 'order-1',
  adminAlertedAt: null,
  totalAmount: 450,
  paymentMethod: 'COD',
  guestEmail: 'buyer@example.com',
  shippingAddressSnapshot: JSON.stringify({ fullName: 'Ahmed', street: '12 St', city: 'Cairo' }),
  user: null,
  _count: { items: 2 },
};

beforeEach(() => {
  jest.clearAllMocks();
  order.updateMany.mockResolvedValue({ count: 1 });
});

describe('sendOrderAdminAlertOnce', () => {
  it('emails the admins and marks the order once the email went out', async () => {
    order.findUnique.mockResolvedValue(pending);
    notify.mockResolvedValue(true);

    await expect(sendOrderAdminAlertOnce('order-1')).resolves.toBe(true);
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        orderId: 'order-1',
        customerName: 'Ahmed',
        customerEmail: 'buyer@example.com',
        itemCount: 2,
        shippingAddress: '12 St, Cairo',
      })
    );
    expect(order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', adminAlertedAt: null },
      data: { adminAlertedAt: expect.any(Date) },
    });
  });

  it('leaves the order unmarked when the email failed, so it is retried', async () => {
    order.findUnique.mockResolvedValue(pending);
    notify.mockResolvedValue(false);

    await expect(sendOrderAdminAlertOnce('order-1')).resolves.toBe(false);
    expect(order.updateMany).not.toHaveBeenCalled();
  });

  it('does not email twice for an order already alerted', async () => {
    order.findUnique.mockResolvedValue({ ...pending, adminAlertedAt: new Date() });

    await expect(sendOrderAdminAlertOnce('order-1')).resolves.toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it('never throws', async () => {
    order.findUnique.mockRejectedValue(new Error('db down'));
    await expect(sendOrderAdminAlertOnce('order-1')).resolves.toBe(false);
  });
});

describe('sendMissedOrderAdminAlerts', () => {
  it('sends the alerts for orders placed before the server started', async () => {
    const startedAt = new Date();
    order.findMany.mockResolvedValue([{ id: 'order-1' }]);
    order.findUnique.mockResolvedValue(pending);
    notify.mockResolvedValue(true);

    await expect(sendMissedOrderAdminAlerts({ startedAt })).resolves.toBe(1);
    const [args] = order.findMany.mock.calls[0] as [
      { where: { adminAlertedAt: null; createdAt: { lt: Date } } },
    ];
    const where = args.where;
    expect(where.adminAlertedAt).toBeNull();
    expect(where.createdAt.lt).toBe(startedAt);
  });
});
