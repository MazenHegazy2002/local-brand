// Email notification utility
// For production, integrate with SendGrid, Resend, AWS SES, or similar

import { CONTACT_PHONE, SUPPORT_EMAIL, VAT_RATE, PLATFORM_URL } from '@/lib/constants';
import type { Order, User, OrderItem } from '@/types';

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
}

export interface SendResult {
  ok: boolean;
  provider: 'smtp' | 'resend' | 'none';
  error?: string;
  /** Short failure code, such as ETIMEDOUT, EAUTH, ECONNREFUSED or 550. */
  code?: string;
}

/** What happened to the last emails this server tried to send (shown on /api/health). */
export interface EmailStatus {
  lastOkAt?: string;
  lastOkProvider?: string;
  lastFailAt?: string;
  lastFailProvider?: string;
  lastFailCode?: string;
}

const statusStore = globalThis as unknown as { __brandyyEmailStatus?: EmailStatus };

export function getEmailStatus(): EmailStatus {
  return { ...(statusStore.__brandyyEmailStatus || {}) };
}

/** A short, safe code for an email failure: no addresses, hosts or passwords. */
export function emailErrorCode(err: unknown): string {
  const e = err as { code?: string; responseCode?: number; message?: string };
  if (e?.responseCode) return String(e.responseCode);
  if (e?.code) return String(e.code);
  const m = String(e?.message || '');
  if (/timeout|timed out/i.test(m)) return 'ETIMEDOUT';
  if (/greeting/i.test(m)) return 'EGREETING';
  if (/auth|login|credentials/i.test(m)) return 'EAUTH';
  if (/refused/i.test(m)) return 'ECONNREFUSED';
  if (/not found|ENOTFOUND|getaddrinfo/i.test(m)) return 'EDNS';
  return 'UNKNOWN';
}

/**
 * Plain-text copy of an HTML email. Gmail and other filters score HTML-only mail
 * as more spam-like, so every message carries both parts.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(
      /<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
      (_m, href: string, label: string) => {
        const text = label.replace(/<[^>]+>/g, '').trim();
        return text && text !== href ? `${text} (${href})` : href;
      }
    )
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|tr|li|table)>/gi, '\n')
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Brandyy logo at the top of every email (public/email-logo.png, 160px). */
export function withLogo(html: string): string {
  if (html.includes('/email-logo.png')) return html;
  const logo =
    `<div style="text-align:center;padding:24px 0 8px">` +
    `<img src="${PLATFORM_URL}/email-logo.png" width="80" height="80" alt="Brandyy" ` +
    `style="display:inline-block;border:0;outline:none;border-radius:50%" /></div>`;
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, m => m + logo) : logo + html;
}

export async function sendEmail(options: EmailOptions): Promise<boolean> {
  return (await sendEmailDetailed(options)).ok;
}

/** Same as sendEmail, but says which provider was used and why it failed. */
export async function sendEmailDetailed(options: EmailOptions): Promise<SendResult> {
  const result = await sendEmailDetailedInner(options);
  const now = new Date().toISOString();
  const prev = statusStore.__brandyyEmailStatus || {};
  statusStore.__brandyyEmailStatus = result.ok
    ? { ...prev, lastOkAt: now, lastOkProvider: result.provider }
    : {
        ...prev,
        lastFailAt: now,
        lastFailProvider: result.provider,
        lastFailCode: result.code || 'UNKNOWN',
      };
  return result;
}

async function sendEmailDetailedInner(options: EmailOptions): Promise<SendResult> {
  const { to, subject } = options;
  const html = withLogo(options.html);
  const text = htmlToText(options.html);
  const replyTo = SUPPORT_EMAIL;

  let provider = 'resend';
  let emailFrom = 'noreply@brandyy.shop';
  let emailFromName = 'Brandyy';
  let resendKey = process.env.RESEND_API_KEY || '';
  let smtpHost = '';
  let smtpPort = 587;
  let smtpUser = '';
  let smtpPass = '';

  try {
    const { getSetting } = await import('@/lib/admin-settings-registry');
    const { readSecret } = await import('@/lib/secrets');
    provider = await getSetting<string>('EMAIL_PROVIDER').catch(() => 'resend');
    const rawEmailFrom = await getSetting<string>('EMAIL_FROM').catch(() => '');
    const validFrom = rawEmailFrom && !rawEmailFrom.includes('brandy.com') ? rawEmailFrom : '';
    emailFrom = validFrom || process.env.RESEND_FROM_ADDRESS || 'noreply@brandyy.shop';
    emailFromName = await getSetting<string>('EMAIL_FROM_NAME').catch(() => 'Brandyy');

    const dbResendKeyRaw = await getSetting<string>('RESEND_API_KEY').catch(() => '');
    const dbResendKey = dbResendKeyRaw ? readSecret(dbResendKeyRaw) || dbResendKeyRaw : '';
    const envResendKey = process.env.RESEND_API_KEY || '';

    const isValidKey = (k: string) => k.startsWith('re_') && !k.includes('re_your_key');
    resendKey = isValidKey(dbResendKey)
      ? dbResendKey
      : isValidKey(envResendKey)
        ? envResendKey
        : '';

    smtpHost = await getSetting<string>('SMTP_HOST').catch(() => '');
    smtpPort = await getSetting<number>('SMTP_PORT').catch(() => 587);
    smtpUser = await getSetting<string>('SMTP_USER').catch(() => '');
    const rawSmtpPass = await getSetting<string>('SMTP_PASS').catch(() => '');
    smtpPass = rawSmtpPass ? readSecret(rawSmtpPass) || rawSmtpPass : '';
  } catch (err) {
    console.error('[email] failed to fetch admin settings, using env fallbacks:', err);
  }

  // File logging fallback: write to emails.log inside the workspace
  try {
    const fs = await import('fs');
    const path = await import('path');
    const workspaceRoot = process.cwd();
    const logPath = path.join(workspaceRoot, 'emails.log');
    const timestamp = new Date().toISOString();
    const logEntry = `[${timestamp}] TO: ${to}\nSUBJECT: ${subject}\nHTML:\n${html}\n${'='.repeat(80)}\n\n`;
    fs.appendFileSync(logPath, logEntry, 'utf8');
    console.log(`[email] Logged email to ${logPath}`);
  } catch (err) {
    console.error('[email] Failed to write to emails.log:', err);
  }

  let smtpError = '';
  let smtpCode = '';
  if (provider === 'smtp' && smtpHost) {
    try {
      const nodemailer = await import('nodemailer');
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        // A mail server that stops answering must not hold a send for 10 minutes,
        // but a slow mail server can take more than 15 seconds to connect and
        // greet. No email went out after 15-30 second limits shipped on Dec 14,
        // so keep them generous: they only cut off a server that is truly stuck.
        connectionTimeout: 90_000,
        greetingTimeout: 90_000,
        socketTimeout: 180_000,
        auth: smtpUser
          ? {
              user: smtpUser,
              pass: smtpPass,
            }
          : undefined,
      });

      try {
        await transporter.sendMail({
          from: `"${emailFromName}" <${emailFrom}>`,
          to,
          replyTo,
          subject,
          html,
          text,
        });
      } catch (err) {
        // The server may refuse a From the login doesn't own (Stalwart: "501 5.5.4 You
        // are not allowed to send from this address"). Retry from the login itself.
        const refusedFrom = /not allowed to send from|5\.5\.4|5\.7\.1|553/i.test(
          (err as Error).message
        );
        if (!refusedFrom || !smtpUser.includes('@') || smtpUser === emailFrom) throw err;
        console.warn(`[email] SMTP refused From ${emailFrom}; retrying from ${smtpUser}`);
        await transporter.sendMail({
          from: `"${emailFromName}" <${smtpUser}>`,
          to,
          replyTo,
          subject,
          html,
          text,
        });
      }
      return { ok: true, provider: 'smtp' };
    } catch (err) {
      smtpError = (err as Error).message;
      smtpCode = emailErrorCode(err);
      console.error('[email] SMTP send failed:', err);
      // Fall through to Resend or fallback below
    }
  }

  if (resendKey) {
    try {
      const { Resend } = await import('resend');
      const resend = new Resend(resendKey);
      const fromAddress = `"${emailFromName}" <${emailFrom}>`;
      const { data, error } = await resend.emails.send({
        from: fromAddress,
        to,
        replyTo,
        subject,
        html,
        text,
      });
      if (error) {
        console.error('[email] Resend rejected the message:', JSON.stringify(error));
        return { ok: false, provider: 'resend', error: error.message, code: error.name || 'RESEND' };
      }
      console.log('[email] Resend successfully sent email. ID:', data?.id);
      return { ok: true, provider: 'resend' };
    } catch (err) {
      console.error('[email] Failed to send via Resend:', err);
      return {
        ok: false,
        provider: 'resend',
        error: (err as Error).message,
        code: emailErrorCode(err),
      };
    }
  }

  if (smtpError) return { ok: false, provider: 'smtp', error: smtpError, code: smtpCode };

  // No provider configured. In production that means mail is silently lost, so say so.
  if (process.env.NODE_ENV === 'production') {
    console.error(
      `[email] NOT SENT to ${to}: "${subject}" — no email provider configured (Admin OS → Settings → Email).`
    );
    return {
      ok: false,
      provider: 'none',
      code: 'NO_PROVIDER',
      error:
        'No email provider configured. Set Custom SMTP (or a Resend key) in Admin OS → Settings → Email.',
    };
  }
  console.log(
    `[email] Development fallback — would have sent to ${to}: "${subject}". Check emails.log for contents.`
  );
  return { ok: true, provider: 'none' };
}

export function generateOrderConfirmationEmail(order: Order, user: User | null): string {
  const itemsList =
    order.items
      ?.map(
        (item: OrderItem) => `
    <tr>
      <td style="padding: 12px; border-bottom: 1px solid #eee;">
        <strong>${item.productTitleSnapshot}</strong><br>
        <small style="color: #666;">Qty: ${item.quantity} × ${item.priceAtPurchase} EGP</small>
      </td>
      <td style="padding: 12px; border-bottom: 1px solid #eee; text-align: right;">
        <strong>${(item.priceAtPurchase * item.quantity).toLocaleString()} EGP</strong>
      </td>
    </tr>
  `
      )
      .join('') || '';

  const address = order.shippingAddressSnapshot ? JSON.parse(order.shippingAddressSnapshot) : {};

  const subtotalAfterDiscount = (order.totalAmount - order.shippingFee) / (1 + VAT_RATE);
  const subtotalBeforeDiscount = subtotalAfterDiscount + order.discountAmount;
  const vatAmount = subtotalAfterDiscount * VAT_RATE;

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f9f9f9; padding: 20px;">
  <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden;">
    <!-- Header -->
    <div style="background: #1e3b8a; color: white; padding: 30px; text-align: center;">
      <h1 style="margin: 0; font-size: 24px;">BRANDY</h1>
      <p style="margin: 8px 0 0; opacity: 0.8;">Order Confirmation</p>
    </div>

    <!-- Content -->
    <div style="padding: 30px;">
      <h2 style="color: #333; margin-top: 0;">Thank you for your order!</h2>
      <p style="color: #666; line-height: 1.6;">
        Dear ${user?.name || 'Customer'},<br><br>
        Your order has been confirmed and is being processed. Below are your order details:
      </p>

      <!-- Order Info -->
      <div style="background: #f5f5f5; border-radius: 8px; padding: 20px; margin: 20px 0;">
        <p style="margin: 0 0 8px;"><strong>Order ID:</strong> ${order.id}</p>
        <p style="margin: 0 0 8px;"><strong>Date:</strong> ${new Date(order.createdAt).toLocaleDateString()}</p>
        <p style="margin: 0;"><strong>Status:</strong> <span style="color: #0F6E56;">Confirmed</span></p>
      </div>

      <!-- Items Table -->
      <table style="width: 100%; border-collapse: collapse; margin: 20px 0;">
        <thead>
          <tr>
            <th style="text-align: left; padding: 12px; border-bottom: 2px solid #1e3b8a;">Product</th>
            <th style="text-align: right; padding: 12px; border-bottom: 2px solid #1e3b8a;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${itemsList}
        </tbody>
      </table>

      <!-- Summary -->
      <div style="border-top: 2px solid #eee; padding-top: 20px; margin-top: 20px;">
        <div style="display: flex; justify-content: space-between; margin: 8px 0;">
          <span>Subtotal:</span>
          <span>${subtotalBeforeDiscount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP</span>
        </div>
        ${
          order.discountAmount > 0
            ? `
        <div style="display: flex; justify-content: space-between; margin: 8px 0; color: green;">
          <span>Discount:</span>
          <span>-${order.discountAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP</span>
        </div>
        `
            : ''
        }
        <div style="display: flex; justify-content: space-between; margin: 8px 0;">
          <span>VAT (14%):</span>
          <span>${vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP</span>
        </div>
        <div style="display: flex; justify-content: space-between; margin: 8px 0;">
          <span>Shipping:</span>
          <span>${order.shippingFee.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP</span>
        </div>
        <div style="display: flex; justify-content: space-between; margin: 12px 0 0; padding-top: 12px; border-top: 1px solid #eee; font-size: 18px; font-weight: bold;">
          <span>Total:</span>
          <span style="color: #1e3b8a;">${order.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EGP</span>
        </div>
      </div>

      <!-- Shipping Address -->
      <div style="margin-top: 30px;">
        <h3 style="color: #333; margin-bottom: 10px;">Shipping Address</h3>
        <p style="color: #666; line-height: 1.6;">
          ${address.street || 'N/A'}<br>
          ${address.city || ''}, ${address.governorate || ''}<br>
          Egypt
        </p>
      </div>

      <!-- Help -->
      <div style="background: #f0f9ff; border-radius: 8px; padding: 20px; margin-top: 30px; text-align: center;">
        <p style="margin: 0; color: #1e3b8a; font-weight: 600;">Need help?</p>
        <p style="margin: 8px 0 0; color: #666;">Contact us at ${SUPPORT_EMAIL} or call ${CONTACT_PHONE}</p>
      </div>
    </div>

    <!-- Footer -->
    <div style="background: #333; color: white; padding: 20px; text-align: center; font-size: 12px;">
      <p style="margin: 0;">© 2026 Brandyy. All rights reserved.</p>
      <p style="margin: 8px 0 0; opacity: 0.7;">This is an automated email. Please do not reply.</p>
    </div>
  </div>
</body>
</html>
  `;
}

export function generateShippingNotificationEmail(
  order: Order,
  user: User | null,
  trackingNumber?: string
): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f9f9f9; padding: 20px;">
  <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden;">
    <div style="background: #0F6E56; color: white; padding: 30px; text-align: center;">
      <h1 style="margin: 0;">Your Order Has Shipped! 📦</h1>
    </div>
    <div style="padding: 30px;">
      <p>Dear ${user?.name || 'Customer'},</p>
      <p>Great news! Your order is on its way.</p>
      ${trackingNumber ? `<p><strong>Tracking Number:</strong> ${trackingNumber}</p>` : ''}
      <p>You can track your order status at: <a href="${PLATFORM_URL}/track/${order.id}">Track Order</a></p>
    </div>
  </div>
</body>
</html>
  `;
}

export function generateOrderCancelledEmail(
  order: Order,
  user: User | null,
  reason?: string
): string {
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f9f9f9; padding: 20px;">
  <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden;">
    <div style="background: #DC2626; color: white; padding: 30px; text-align: center;">
      <h1 style="margin: 0;">Order Cancelled</h1>
    </div>
    <div style="padding: 30px;">
      <p>Hi ${user?.name || 'Customer'},</p>
      <p>Your order <strong>#${order.id.slice(0, 8)}</strong> has been cancelled as requested.</p>
      ${reason ? `<p><em>Reason: ${reason}</em></p>` : ''}
      <p>If the order was already paid, a refund of <strong>${order.totalAmount.toLocaleString()} EGP</strong> will be processed back to your original payment method within 5-7 business days.</p>
      <p>If you believe this cancellation is an error, please contact us at ${SUPPORT_EMAIL}.</p>
      <hr>
      <p style="color: #666; font-size: 13px;">— Brandyy</p>
    </div>
  </div>
</body>
</html>
  `;
}

export function generateDeliveryConfirmationEmail(order: Order, user: User | null): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f9f9f9; padding: 20px;">
  <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden;">
    <div style="background: #10B981; color: white; padding: 30px; text-align: center;">
      <h1 style="margin: 0;">Delivered! 🎉</h1>
    </div>
    <div style="padding: 30px;">
      <p>Hi ${user?.name || 'Customer'},</p>
      <p>Your order <strong>#${order.id.slice(0, 8)}</strong> has been delivered.</p>
      <p>We hope you love it! You have 14 days to return it if you're not 100% satisfied.</p>
      <p>
        <a href="${PLATFORM_URL}/dashboard/orders/${order.id}" style="display:inline-block;padding:12px 24px;background:#10B981;color:white;text-decoration:none;border-radius:8px;font-weight:bold;">Leave a Review</a>
      </p>
      <hr>
      <p style="color: #666; font-size: 13px;">Need help? Contact ${SUPPORT_EMAIL}</p>
    </div>
  </div>
</body>
</html>
  `;
}

export function generateRefundProcessedEmail(
  order: Order,
  user: User | null,
  refundAmount: number
): string {
  return `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f9f9f9; padding: 20px;">
  <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden;">
    <div style="background: #3B82F6; color: white; padding: 30px; text-align: center;">
      <h1 style="margin: 0;">Refund Processed 💰</h1>
    </div>
    <div style="padding: 30px;">
      <p>Hi ${user?.name || 'Customer'},</p>
      <p>Your refund of <strong>${refundAmount.toLocaleString()} EGP</strong> for order <strong>#${order.id.slice(0, 8)}</strong> has been processed.</p>
      <p>Depending on your payment method, it may take 5-7 business days to appear in your account.</p>
      <hr>
      <p style="color: #666; font-size: 13px;">Questions? Contact ${SUPPORT_EMAIL}</p>
    </div>
  </div>
</body>
</html>
  `;
}

const ORDER_STATUS_NOTES: Record<string, { title: string; body: string }> = {
  SHIPPED: { title: 'Your order shipped 🚚', body: 'is on its way.' },
  DELIVERED: { title: 'Order delivered ✅', body: 'was delivered. Enjoy, and leave a review!' },
  CANCELLED: { title: 'Order cancelled', body: 'was cancelled.' },
  RETURNED: { title: 'Refund processed', body: 'was refunded.' },
};

export async function triggerOrderStatusEmail(orderId: string, status: string): Promise<boolean> {
  try {
    const { prisma } = await import('@/lib/prisma');
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, user: true },
    });
    if (!order) return false;

    const emailTo = order.user?.email || order.guestEmail;
    if (!emailTo) return false;

    const userObj = order.user ? (order.user as unknown as User) : null;
    let subject = '';
    let html = '';

    if (status === 'SHIPPED') {
      subject = `Your Order Has Shipped! - ${order.id.slice(0, 8)}`;
      html = generateShippingNotificationEmail(order as unknown as Order, userObj);
    } else if (status === 'DELIVERED') {
      subject = `Your Order Has Been Delivered! - ${order.id.slice(0, 8)}`;
      html = generateDeliveryConfirmationEmail(order as unknown as Order, userObj);
    } else if (status === 'CANCELLED') {
      subject = `Order Cancelled - ${order.id.slice(0, 8)}`;
      html = generateOrderCancelledEmail(order as unknown as Order, userObj);
    } else if (status === 'RETURNED') {
      subject = `Refund Processed - ${order.id.slice(0, 8)}`;
      html = generateRefundProcessedEmail(order as unknown as Order, userObj, order.totalAmount);
    } else {
      return false;
    }

    // App users also get it in their notifications list and as a push on their phone.
    if (order.userId) {
      const { notifyUser, pushToUser } = await import('@/lib/notification-helpers');
      const ref = `#${order.id.slice(0, 8).toUpperCase()}`;
      const note = ORDER_STATUS_NOTES[status];
      const link = `/order/${order.id}`;
      await notifyUser({
        userId: order.userId,
        title: note.title,
        message: `${ref} ${note.body}`,
        link,
      });
      await pushToUser(order.userId, note.title, `${ref} ${note.body}`, link);
    }

    return await sendEmail({ to: emailTo, subject, html });
  } catch (err) {
    console.error(`[email] triggerOrderStatusEmail failed for ${orderId} (${status}):`, err);
    return false;
  }
}
