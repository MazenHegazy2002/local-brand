/**
 * @jest-environment node
 */
const updateMany = jest.fn();
const findUnique = jest.fn();
jest.mock('@/lib/prisma', () => ({ prisma: { order: { updateMany, findUnique } } }));

import { reportPurchaseOnce } from '@/lib/server-events';

const fetchMock = jest.fn();

beforeEach(() => {
  updateMany.mockReset();
  findUnique.mockReset();
  fetchMock.mockReset().mockResolvedValue({ ok: true, text: async () => '' });
  global.fetch = fetchMock as unknown as typeof fetch;
  process.env.META_CONVERSIONS_API_TOKEN = 'test-token';
});

afterAll(() => {
  delete process.env.META_CONVERSIONS_API_TOKEN;
});

describe('reportPurchaseOnce', () => {
  it('only claims website orders that are paid or delivered and not yet reported', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    await reportPurchaseOnce('o1');
    const where = updateMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      id: 'o1',
      purchaseTrackedAt: null,
      source: 'WEBSITE',
      status: { notIn: ['CANCELLED', 'RETURNED'] },
      OR: [{ paymentStatus: 'PAID' }, { status: 'DELIVERED' }],
    });
  });

  it('sends nothing when the order was not claimed', async () => {
    updateMany.mockResolvedValue({ count: 0 });
    expect(await reportPurchaseOnce('o1')).toBe(false);
    expect(findUnique).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends one Purchase with the details saved at checkout', async () => {
    updateMany.mockResolvedValue({ count: 1 });
    findUnique.mockResolvedValue({
      id: 'o1',
      totalAmount: 770,
      guestEmail: 'buyer@example.com',
      user: null,
      shippingAddressSnapshot: JSON.stringify({ phone: '01012345678' }),
      adTrackingContext: JSON.stringify({ fbp: 'fb.1.1.1', fbc: null }),
      items: [
        {
          status: 'DELIVERED',
          variantId: 'v1',
          priceAtPurchase: 770,
          quantity: 1,
          variant: { product: { id: 'p1', slug: 'crewneck' } },
        },
        {
          status: 'CANCELLED',
          variantId: 'v2',
          priceAtPurchase: 100,
          quantity: 1,
          variant: { product: { id: 'p2', slug: 'socks' } },
        },
      ],
    });

    expect(await reportPurchaseOnce('o1')).toBe(true);
    const metaCall = fetchMock.mock.calls.find(([url]) =>
      String(url).includes('graph.facebook.com')
    );
    expect(metaCall).toBeDefined();
    const event = JSON.parse(metaCall![1].body).data[0];
    expect(event.event_name).toBe('Purchase');
    expect(event.event_id).toBe('o1');
    expect(event.user_data.fbp).toBe('fb.1.1.1');
    expect(event.custom_data.contents).toHaveLength(1);
  });
});
