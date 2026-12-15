/**
 * @jest-environment node
 */
jest.mock('@/lib/prisma', () => ({ prisma: {} }));

import { checkMetaConversionsToken } from '@/lib/server-events';

const fetchMock = jest.fn();

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock as unknown as typeof fetch;
  delete process.env.META_CONVERSIONS_API_TOKEN;
  delete process.env.FB_ACCESS_TOKEN;
});

describe('checkMetaConversionsToken', () => {
  it('reports a missing token without calling Meta', async () => {
    expect(await checkMetaConversionsToken()).toEqual({ status: 'missing' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports ok when Meta accepts the token, sending it only in a header', async () => {
    process.env.META_CONVERSIONS_API_TOKEN = 'secret-token';
    fetchMock.mockResolvedValue({ ok: true });
    expect(await checkMetaConversionsToken()).toEqual({ status: 'ok' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).not.toContain('secret-token');
    expect(init.headers.Authorization).toBe('Bearer secret-token');
  });

  it("reports invalid with Meta's message, never echoing the token", async () => {
    process.env.META_CONVERSIONS_API_TOKEN = 'secret-token';
    fetchMock.mockResolvedValue({
      ok: false,
      json: async () => ({ error: { message: 'Error validating secret-token: expired' } }),
    });
    const result = await checkMetaConversionsToken();
    expect(result.status).toBe('invalid');
    expect(result.message).not.toContain('secret-token');
  });

  it('reports unreachable when the request fails', async () => {
    process.env.META_CONVERSIONS_API_TOKEN = 'secret-token';
    fetchMock.mockRejectedValue(new Error('network'));
    expect(await checkMetaConversionsToken()).toEqual({ status: 'unreachable' });
  });
});
