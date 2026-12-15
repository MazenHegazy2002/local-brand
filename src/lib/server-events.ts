import crypto from 'crypto';

/**
 * Server-Side Event Dispatcher for Meta Conversions API (CAPI) & TikTok Events API
 */

export interface ServerPurchasePayload {
  orderId: string;
  totalAmount: number;
  currency?: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
  /** Meta browser ID (_fbp cookie) */
  fbp?: string | null;
  /** Meta click ID (_fbc cookie), set when the buyer came from an ad */
  fbc?: string | null;
  items?: Array<{
    id: string;
    title?: string;
    price: number;
    quantity: number;
  }>;
}

function hashString(val: string): string {
  return crypto.createHash('sha256').update(val.trim().toLowerCase()).digest('hex');
}

/**
 * Meta wants phone numbers with the country code. Egyptian numbers are usually
 * typed as 01XXXXXXXXX, so turn those into 201XXXXXXXXX.
 */
export function normalizePhoneForMeta(phone: string): string {
  let digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('01')) digits = `2${digits}`;
  return digits;
}

/**
 * Reads the buyer's Meta cookies, IP address and browser from the current
 * request, so the Conversions API event can be matched to the person who saw
 * the ad. Payment callbacks come from the payment company, not the buyer, so
 * nothing is returned unless the request carries the buyer's _fbp cookie.
 */
export async function readBrowserContext(): Promise<
  Pick<ServerPurchasePayload, 'fbp' | 'fbc' | 'clientIp' | 'userAgent'>
> {
  try {
    const { cookies, headers } = await import('next/headers');
    const cookieStore = await cookies();
    const fbp = cookieStore.get('_fbp')?.value;
    if (!fbp) return {};
    const headerList = await headers();
    const forwardedFor = headerList.get('x-forwarded-for');
    return {
      fbp,
      fbc: cookieStore.get('_fbc')?.value || null,
      clientIp: forwardedFor?.split(',')[0]?.trim() || headerList.get('x-real-ip') || null,
      userAgent: headerList.get('user-agent') || null,
    };
  } catch {
    return {};
  }
}

/**
 * The Meta Conversions API token. The one saved in Admin OS → Settings → Plugins /
 * Tracking wins, so the admin can set or replace it without touching the server;
 * the server's environment is the fallback. Never log or return this value.
 */
export async function getMetaConversionsToken(): Promise<string | null> {
  try {
    const { getSetting } = await import('@/lib/admin-settings-registry');
    const saved = await getSetting<string>('META_CONVERSIONS_API_TOKEN');
    if (typeof saved === 'string' && saved.trim()) return saved.trim();
  } catch {
    /* settings unavailable: fall back to the environment */
  }
  const fromEnv = process.env.META_CONVERSIONS_API_TOKEN || process.env.FB_ACCESS_TOKEN;
  return fromEnv && fromEnv.trim() ? fromEnv.trim() : null;
}

/**
 * Send Purchase event to Meta Conversions API (CAPI)
 */
export async function sendMetaCapiPurchaseEvent(payload: ServerPurchasePayload): Promise<boolean> {
  const pixelId =
    process.env.NEXT_PUBLIC_META_PIXEL_ID || process.env.META_PIXEL_ID || '1150111797667939';
  const accessToken = await getMetaConversionsToken();
  const testEventCode = process.env.META_TEST_EVENT_CODE;

  if (!pixelId || !accessToken) {
    // Skipped: credentials not set
    return false;
  }

  try {
    const eventTime = Math.floor(Date.now() / 1000);

    const userData: Record<string, any> = {};

    if (payload.customerEmail) {
      userData.em = [hashString(payload.customerEmail)];
    }

    if (payload.customerPhone) {
      const cleanPhone = normalizePhoneForMeta(payload.customerPhone);
      if (cleanPhone) {
        userData.ph = [hashString(cleanPhone)];
      }
    }

    if (payload.clientIp) {
      userData.client_ip_address = payload.clientIp;
    }

    if (payload.userAgent) {
      userData.client_user_agent = payload.userAgent;
    }

    if (payload.fbp) {
      userData.fbp = payload.fbp;
    }

    if (payload.fbc) {
      userData.fbc = payload.fbc;
    }

    const contents = (payload.items || []).map(item => ({
      id: item.id,
      quantity: item.quantity,
      item_price: item.price,
    }));

    const eventData: Record<string, any> = {
      event_name: 'Purchase',
      event_time: eventTime,
      event_id: payload.orderId,
      action_source: 'website',
      event_source_url: `${process.env.NEXT_PUBLIC_APP_URL || 'https://brandyy.shop'}/checkout`,
      user_data: userData,
      custom_data: {
        currency: payload.currency || 'EGP',
        value: Number(payload.totalAmount) || 0,
        content_type: 'product',
        contents,
      },
    };

    const body: Record<string, any> = {
      data: [eventData],
    };

    if (testEventCode) {
      body.test_event_code = testEventCode;
    }

    const res = await fetch(
      `https://graph.facebook.com/v19.0/${pixelId}/events?access_token=${accessToken}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      console.error('Meta CAPI Purchase Event failed:', res.status, errText);
      return false;
    }

    return true;
  } catch (err) {
    console.error('Meta CAPI dispatch exception:', err);
    return false;
  }
}

export type MetaTokenStatus = 'ok' | 'missing' | 'invalid' | 'unreachable';

/**
 * Asks Meta whether the Conversions API token can read the pixel, without sending
 * any event. Used by the admin Health tab. A missing token makes purchase reports
 * skip silently, so this is the only place that shows it. Never returns the token.
 */
export async function checkMetaConversionsToken(): Promise<{
  status: MetaTokenStatus;
  message?: string;
}> {
  const pixelId =
    process.env.NEXT_PUBLIC_META_PIXEL_ID || process.env.META_PIXEL_ID || '1150111797667939';
  const accessToken = await getMetaConversionsToken();
  if (!accessToken) return { status: 'missing' };

  try {
    const res = await fetch(`https://graph.facebook.com/v19.0/${pixelId}?fields=id,name`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    if (res.ok) return { status: 'ok' };
    let message: string | undefined;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      message = body?.error?.message?.split(accessToken).join('[token]').slice(0, 200);
    } catch {
      /* no JSON body */
    }
    return { status: 'invalid', message };
  } catch {
    return { status: 'unreachable' };
  }
}

/**
 * Send Purchase event to TikTok Events API
 */
export async function sendTikTokEventsApiPurchase(
  payload: ServerPurchasePayload
): Promise<boolean> {
  const pixelId = process.env.NEXT_PUBLIC_TIKTOK_PIXEL_ID || process.env.TIKTOK_PIXEL_ID;
  const accessToken = process.env.TIKTOK_EVENTS_API_TOKEN || process.env.TIKTOK_ACCESS_TOKEN;

  if (!pixelId || !accessToken) {
    return false;
  }

  try {
    const contents = (payload.items || []).map(item => ({
      content_id: item.id,
      price: item.price,
      quantity: item.quantity,
    }));

    const userObj: Record<string, string> = {};
    if (payload.customerEmail) userObj.email = hashString(payload.customerEmail);
    if (payload.customerPhone) {
      const cleanPhone = payload.customerPhone.replace(/[^0-9]/g, '');
      if (cleanPhone) userObj.phone_number = hashString(cleanPhone);
    }

    const body = {
      pixel_code: pixelId,
      event: 'CompletePayment',
      event_id: payload.orderId,
      timestamp: new Date().toISOString(),
      context: {
        user: userObj,
        ip: payload.clientIp || '',
        user_agent: payload.userAgent || '',
      },
      properties: {
        currency: payload.currency || 'EGP',
        value: Number(payload.totalAmount) || 0,
        contents,
      },
    };

    const res = await fetch('https://business-api.tiktok.com/open_api/v1.3/event/track/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Access-Token': accessToken,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error('TikTok Events API Purchase failed:', res.status, errText);
      return false;
    }

    return true;
  } catch (err) {
    console.error('TikTok Events API dispatch exception:', err);
    return false;
  }
}

/**
 * Single master function to trigger server-side purchase tracking across all enabled ad networks
 */
export async function dispatchServerPurchaseEvents(payload: ServerPurchasePayload) {
  try {
    await Promise.allSettled([
      sendMetaCapiPurchaseEvent(payload),
      sendTikTokEventsApiPurchase(payload),
    ]);
  } catch (err) {
    console.error('Error dispatching server purchase events:', err);
  }
}

type BrowserContext = Pick<ServerPurchasePayload, 'fbp' | 'fbc' | 'clientIp' | 'userAgent'>;

/** Saved on the order at checkout, read back when the Purchase is reported. */
export function serializeBrowserContext(ctx: BrowserContext): string | null {
  return ctx && Object.keys(ctx).length > 0 ? JSON.stringify(ctx) : null;
}

function parseBrowserContext(raw: string | null | undefined): BrowserContext {
  if (!raw) return {};
  try {
    const ctx = JSON.parse(raw) as BrowserContext;
    return {
      fbp: ctx.fbp || null,
      fbc: ctx.fbc || null,
      clientIp: ctx.clientIp || null,
      userAgent: ctx.userAgent || null,
    };
  } catch {
    return {};
  }
}

/**
 * Reports a website order to Meta (Conversions API) and TikTok (Events API)
 * as a Purchase, once, when it is actually a sale: paid, or delivered.
 *
 * Placing an order is not a purchase: cash on delivery can be refused at the
 * door, Fawry references expire unpaid, and InstaPay / Vodafone Cash transfers
 * wait for confirmation. Call this after any change that can mark an order
 * PAID or DELIVERED; it does nothing for other orders, for orders already
 * reported, for cancelled or returned orders, and for orders staff entered by
 * hand. Never throws.
 */
export async function reportPurchaseOnce(orderId: string): Promise<boolean> {
  try {
    const { prisma } = await import('@/lib/prisma');

    // Claim the order first, so two callbacks at once can't both send it.
    const claimed = await prisma.order.updateMany({
      where: {
        id: orderId,
        purchaseTrackedAt: null,
        source: 'WEBSITE',
        status: { notIn: ['CANCELLED', 'RETURNED'] },
        OR: [{ paymentStatus: 'PAID' }, { status: 'DELIVERED' }],
      },
      data: { purchaseTrackedAt: new Date() },
    });
    if (claimed.count !== 1) return false;

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { email: true } },
        items: {
          include: {
            variant: { select: { product: { select: { id: true, slug: true } } } },
          },
        },
      },
    });
    if (!order) return false;

    let phone: string | undefined;
    try {
      phone = JSON.parse(order.shippingAddressSnapshot)?.phone || undefined;
    } catch {}

    const { metaContentId } = await import('@/lib/meta-content-id');
    await dispatchServerPurchaseEvents({
      orderId: order.id,
      totalAmount: order.totalAmount,
      currency: 'EGP',
      customerEmail: order.user?.email || order.guestEmail || undefined,
      customerPhone: phone,
      ...parseBrowserContext(order.adTrackingContext),
      items: order.items
        .filter(i => !['CANCELLED', 'RETURNED', 'REFUNDED'].includes(i.status))
        .map(i => ({
          // Same ID as the catalog feed and the browser pixel events.
          id: i.variant?.product ? metaContentId(i.variant.product) : i.variantId,
          price: i.priceAtPurchase,
          quantity: i.quantity,
        })),
    });
    return true;
  } catch (err) {
    console.error('Failed to report purchase to ad networks:', err);
    return false;
  }
}
