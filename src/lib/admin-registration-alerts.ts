import { sendEmailDetailed } from '@/lib/email';
import { prisma } from '@/lib/prisma';
import { notifyMultiple } from '@/lib/notification-helpers';

export interface NewRegistrationNotificationParams {
  type: 'CUSTOMER' | 'SELLER' | 'AFFILIATE' | 'MAGIC_LINK' | 'ADMIN_CREATED';
  userId?: string;
  name: string;
  email: string;
  phone?: string | null;
  role?: string;
  // Seller specific details
  storeName?: string;
  sellerType?: string;
  description?: string;
  taxNumber?: string | null;
  governorate?: string;
  city?: string;
  pickupStreet?: string;
  pickupBuilding?: string | null;
  pickupPhone?: string;
  pickupContactName?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
  tiktokUrl?: string | null;
  logoUrl?: string | null;
  // Affiliate specific details
  affiliateCode?: string;
  whatsapp?: string;
  socialLinks?: string;
  promotionMethod?: string;
  notes?: string;
}

export const DEFAULT_ADMIN_EMAILS = ['mazenhegazy6@gmail.com'];

/**
 * Who gets admin alerts: always mazenhegazy6@gmail.com, plus any extra addresses
 * (comma-separated) in Admin OS → Settings → Email → Admin Alert Email Address.
 */
export async function getAdminRecipientEmails(): Promise<string[]> {
  let extra: string[] = [];
  try {
    const { getSetting } = await import('@/lib/admin-settings-registry');
    const raw = await getSetting<string>('ADMIN_NOTIFICATION_EMAIL');
    extra = String(raw || '')
      .split(/[,;\s]+/)
      .map(e => e.trim().toLowerCase())
      .filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  } catch {
    // Settings unavailable: fall back to the default recipient.
  }
  return Array.from(new Set([...DEFAULT_ADMIN_EMAILS, ...extra]));
}

/**
 * Sends one admin alert and logs why it failed, instead of failing silently.
 * Returns whether it was sent.
 */
async function sendToAdmin(to: string, subject: string, html: string): Promise<boolean> {
  try {
    const result = await sendEmailDetailed({ to, subject, html });
    if (!result.ok) {
      console.error(
        `[admin-alerts] "${subject}" to ${to} not sent via ${result.provider}: ${result.error}`
      );
    }
    return result.ok;
  } catch (err) {
    console.error(`[admin-alerts] "${subject}" to ${to} failed:`, err);
    return false;
  }
}

// ============================================================================
// GENERIC ADMIN EVENT ALERT
// ============================================================================

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface AdminEventParams {
  /** Short headline, e.g. "Return requested". Also the in-app notification title. */
  title: string;
  /** Emoji shown before the title in the subject line. */
  icon?: string;
  /** One sentence describing what happened. */
  summary: string;
  /** Detail rows; empty values are skipped. */
  details?: Record<string, string | number | null | undefined>;
  /** Admin OS path, e.g. "/admin-os?tab=orders". */
  link?: string;
  /** Also create an in-app notification for every ADMIN user (default true). */
  inApp?: boolean;
}

export function generateAdminEventEmailHtml(
  params: AdminEventParams,
  appUrl: string
): { subject: string; html: string } {
  const subject = `${params.icon ? `${params.icon} ` : ''}${params.title}`;
  const nowStr = new Date().toLocaleString('en-US', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'full',
    timeStyle: 'medium',
  });
  const rows = Object.entries(params.details || {})
    .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
    .map(
      ([k, v]) =>
        `<tr><td style="padding: 8px 0; color: #64748b; font-weight: 600; width: 35%; vertical-align: top;">${escapeHtml(k)}</td>` +
        `<td style="padding: 8px 0; color: #0f172a; white-space: pre-wrap;">${escapeHtml(v)}</td></tr>`
    )
    .join('');
  const link = `${appUrl}${params.link || '/admin-os'}`;

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; padding: 24px; margin: 0;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0;">
    <div style="background: #1e3b8a; color: #ffffff; padding: 24px; text-align: center;">
      <h1 style="margin: 0; font-size: 20px; font-weight: 800;">${escapeHtml(subject)}</h1>
      <p style="margin: 6px 0 0; opacity: 0.9; font-size: 13px;">Brandyy admin alert</p>
    </div>
    <div style="padding: 24px;">
      <p style="margin: 0 0 16px; font-size: 15px; color: #334155; line-height: 1.5;">${escapeHtml(params.summary)}</p>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 20px;">
        ${rows}
        <tr><td style="padding: 8px 0; color: #64748b; font-weight: 600; width: 35%;">Cairo time</td><td style="padding: 8px 0; color: #0f172a;">${nowStr}</td></tr>
      </table>
      <div style="text-align: center; margin-top: 24px;">
        <a href="${link}" style="display: inline-block; background: #1e3b8a; color: #ffffff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 13px;">
          Open in Admin OS →
        </a>
      </div>
    </div>
  </div>
</body>
</html>`;

  return { subject, html };
}

/**
 * Emails every admin recipient (and, by default, adds an in-app notification for
 * ADMIN users) about something that happened on the platform. Never throws.
 */
export async function notifyAdminEvent(params: AdminEventParams): Promise<void> {
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://brandyy.shop';
    const { subject, html } = generateAdminEventEmailHtml(params, appUrl);
    const recipients = await getAdminRecipientEmails();

    const emailPromises = recipients.map(to => sendToAdmin(to, subject, html));

    const inAppPromise = (async () => {
      if (params.inApp === false) return;
      const admins = await prisma.user.findMany({
        where: { role: 'ADMIN', deletedAt: null },
        select: { id: true },
      });
      if (admins.length === 0) return;
      await notifyMultiple(
        admins.map(a => a.id),
        { title: params.title, message: params.summary, link: params.link, save: true }
      );
    })();

    const results = await Promise.allSettled([...emailPromises, inAppPromise]);
    for (const r of results) {
      if (r.status === 'rejected') console.error('[admin-alerts] alert step failed:', r.reason);
    }
  } catch (err) {
    console.error(`[admin-alerts] Error sending "${params.title}" alert:`, err);
  }
}

export function generateAdminRegistrationEmailHtml(
  params: NewRegistrationNotificationParams,
  appUrl: string
): { subject: string; html: string } {
  const { type, name, email, phone, role } = params;

  let badgeText = '👤 New Customer Registration';
  let badgeColor = '#2563EB'; // Blue
  let subject = `🎉 New Customer Registered: ${name} (${email})`;
  let adminTab = 'users';

  if (type === 'SELLER' || role === 'SELLER') {
    badgeText = '🏪 New Seller Registration / Application';
    badgeColor = '#D97706'; // Amber
    subject = `🏪 New Seller Registered: ${params.storeName || name} (${email})`;
    adminTab = 'sellers';
  } else if (type === 'AFFILIATE') {
    badgeText = '🤝 New Affiliate Application';
    badgeColor = '#059669'; // Emerald
    subject = `🤝 New Affiliate Application: ${name} (${email})`;
    adminTab = 'affiliates';
  }

  const nowStr = new Date().toLocaleString('en-US', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'full',
    timeStyle: 'medium',
  });

  const adminLink = `${appUrl}/admin-os?tab=${adminTab}`;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #f1f5f9; padding: 24px 12px; margin: 0;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.05); border: 1px solid #e2e8f0;">
    
    <!-- Top Header -->
    <div style="background: linear-gradient(135deg, #1e3b8a 0%, #0f172a 100%); padding: 32px 24px; text-align: center; color: #ffffff;">
      <span style="display: inline-block; background: ${badgeColor}; color: #ffffff; padding: 6px 14px; border-radius: 9999px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 12px;">
        ${badgeText}
      </span>
      <h1 style="margin: 0; font-size: 22px; font-weight: 800; letter-spacing: -0.025em; color: #ffffff;">
        New Account Activity Alert
      </h1>
      <p style="margin: 8px 0 0; opacity: 0.85; font-size: 13px;">
        Notification for Mazen Hegazy
      </p>
    </div>

    <!-- Main Body -->
    <div style="padding: 28px 24px;">
      
      <p style="margin: 0 0 20px; font-size: 15px; color: #334155; line-height: 1.5;">
        A new account has just been registered on <strong>Brandyy</strong> with the following details:
      </p>

      <!-- Account Summary Card -->
      <table style="width: 100%; border-collapse: collapse; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; margin-bottom: 24px;">
        <tr>
          <td style="padding: 12px 16px; font-weight: 600; color: #64748b; font-size: 13px; border-bottom: 1px solid #e2e8f0; width: 35%;">Name</td>
          <td style="padding: 12px 16px; font-weight: 700; color: #0f172a; font-size: 14px; border-bottom: 1px solid #e2e8f0;">${name}</td>
        </tr>
        <tr>
          <td style="padding: 12px 16px; font-weight: 600; color: #64748b; font-size: 13px; border-bottom: 1px solid #e2e8f0;">Email</td>
          <td style="padding: 12px 16px; font-weight: 600; color: #1e3b8a; font-size: 14px; border-bottom: 1px solid #e2e8f0;">
            <a href="mailto:${email}" style="color: #1e3b8a; text-decoration: none;">${email}</a>
          </td>
        </tr>
        <tr>
          <td style="padding: 12px 16px; font-weight: 600; color: #64748b; font-size: 13px; border-bottom: 1px solid #e2e8f0;">Phone Number</td>
          <td style="padding: 12px 16px; color: #0f172a; font-size: 14px; border-bottom: 1px solid #e2e8f0;">${phone || 'Not provided'}</td>
        </tr>
        <tr>
          <td style="padding: 12px 16px; font-weight: 600; color: #64748b; font-size: 13px; border-bottom: 1px solid #e2e8f0;">Account Role</td>
          <td style="padding: 12px 16px; color: #0f172a; font-size: 14px; font-weight: 600; border-bottom: 1px solid #e2e8f0;">${role || type}</td>
        </tr>
        <tr>
          <td style="padding: 12px 16px; font-weight: 600; color: #64748b; font-size: 13px;">Registered At</td>
          <td style="padding: 12px 16px; color: #475569; font-size: 13px;">${nowStr} (Cairo Time)</td>
        </tr>
      </table>

      ${
        params.storeName
          ? `
      <!-- Seller Specific Details -->
      <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px; padding: 18px 16px; margin-bottom: 24px;">
        <h3 style="margin: 0 0 12px; font-size: 14px; color: #92400e; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;">
          🏪 Store Information
        </h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          <tr>
            <td style="padding: 4px 0; color: #78350f; font-weight: 600; width: 35%;">Store Name:</td>
            <td style="padding: 4px 0; color: #451a03; font-weight: 700;">${params.storeName}</td>
          </tr>
          ${
            params.sellerType
              ? `<tr><td style="padding: 4px 0; color: #78350f; font-weight: 600;">Business Type:</td><td style="padding: 4px 0; color: #451a03;">${params.sellerType}</td></tr>`
              : ''
          }
          ${
            params.taxNumber
              ? `<tr><td style="padding: 4px 0; color: #78350f; font-weight: 600;">Tax Number:</td><td style="padding: 4px 0; color: #451a03;">${params.taxNumber}</td></tr>`
              : ''
          }
          ${
            params.governorate
              ? `<tr><td style="padding: 4px 0; color: #78350f; font-weight: 600;">Location:</td><td style="padding: 4px 0; color: #451a03;">${params.city || ''}, ${params.governorate}</td></tr>`
              : ''
          }
          ${
            params.pickupStreet
              ? `<tr><td style="padding: 4px 0; color: #78350f; font-weight: 600;">Pickup Address:</td><td style="padding: 4px 0; color: #451a03;">${params.pickupStreet}</td></tr>`
              : ''
          }
          ${
            params.pickupPhone
              ? `<tr><td style="padding: 4px 0; color: #78350f; font-weight: 600;">Pickup Phone:</td><td style="padding: 4px 0; color: #451a03;">${params.pickupPhone}</td></tr>`
              : ''
          }
          ${
            params.description
              ? `<tr><td style="padding: 4px 0; color: #78350f; font-weight: 600; vertical-align: top;">Description:</td><td style="padding: 4px 0; color: #451a03;">${params.description}</td></tr>`
              : ''
          }
          ${
            params.facebookUrl || params.instagramUrl || params.tiktokUrl
              ? `<tr>
                  <td style="padding: 4px 0; color: #78350f; font-weight: 600;">Social Links:</td>
                  <td style="padding: 4px 0; color: #451a03;">
                    ${params.facebookUrl ? `<a href="${params.facebookUrl}" style="color:#1e3b8a;margin-right:8px;">Facebook</a>` : ''}
                    ${params.instagramUrl ? `<a href="${params.instagramUrl}" style="color:#1e3b8a;margin-right:8px;">Instagram</a>` : ''}
                    ${params.tiktokUrl ? `<a href="${params.tiktokUrl}" style="color:#1e3b8a;">TikTok</a>` : ''}
                  </td>
                </tr>`
              : ''
          }
          ${
            params.affiliateCode
              ? `<tr><td style="padding: 4px 0; color: #78350f; font-weight: 600;">Referred By:</td><td style="padding: 4px 0; color: #451a03; font-weight: 700;">🏷️ ${params.affiliateCode}</td></tr>`
              : ''
          }
        </table>
      </div>
      `
          : ''
      }

      ${
        params.type === 'AFFILIATE' && (params.affiliateCode || params.whatsapp)
          ? `
      <!-- Affiliate Details -->
      <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 18px 16px; margin-bottom: 24px;">
        <h3 style="margin: 0 0 12px; font-size: 14px; color: #166534; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;">
          🤝 Affiliate Application Details
        </h3>
        <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
          ${
            params.whatsapp
              ? `<tr><td style="padding: 4px 0; color: #166534; font-weight: 600; width: 35%;">WhatsApp:</td><td style="padding: 4px 0; color: #14532d; font-weight: 700;">${params.whatsapp}</td></tr>`
              : ''
          }
          ${
            params.socialLinks
              ? `<tr><td style="padding: 4px 0; color: #166534; font-weight: 600;">Social Media:</td><td style="padding: 4px 0; color: #14532d;">${params.socialLinks}</td></tr>`
              : ''
          }
          ${
            params.promotionMethod
              ? `<tr><td style="padding: 4px 0; color: #166534; font-weight: 600;">Promotion Method:</td><td style="padding: 4px 0; color: #14532d;">${params.promotionMethod}</td></tr>`
              : ''
          }
          ${
            params.notes
              ? `<tr><td style="padding: 4px 0; color: #166534; font-weight: 600; vertical-align: top;">Notes:</td><td style="padding: 4px 0; color: #14532d;">${params.notes}</td></tr>`
              : ''
          }
        </table>
      </div>
      `
          : ''
      }

      <!-- Admin CTA Button -->
      <div style="text-align: center; margin: 32px 0 16px;">
        <a href="${adminLink}" style="display: inline-block; background: #1e3b8a; color: #ffffff; font-weight: 700; font-size: 14px; text-decoration: none; padding: 14px 32px; border-radius: 10px; box-shadow: 0 4px 12px rgba(30, 59, 138, 0.25);">
          View in Admin OS →
        </a>
      </div>

    </div>

    <!-- Footer -->
    <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px 24px; text-align: center; font-size: 12px; color: #94a3b8;">
      <p style="margin: 0;">This is an automated administrative alert sent to Brandyy Administrators.</p>
      <p style="margin: 4px 0 0;">© 2026 Brandyy. All rights reserved.</p>
    </div>

  </div>
</body>
</html>
  `;

  return { subject, html };
}

/**
 * Sends an email notification to mazenhegazy6@gmail.com and creates in-app notifications for Admins
 * whenever a new customer, seller, or affiliate registers.
 */
export async function notifyAdminNewRegistration(
  params: NewRegistrationNotificationParams
): Promise<void> {
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://brandyy.shop';
    const { subject, html } = generateAdminRegistrationEmailHtml(params, appUrl);

    // List of admin recipient emails
    const recipientEmails = await getAdminRecipientEmails();

    // 1. Send Email Notification to all admins
    const emailPromises = recipientEmails.map(to => sendToAdmin(to, subject, html));

    // 2. Create in-app system notification for Admin users in DB
    const adminNotificationPromise = (async () => {
      try {
        const adminUsers = await prisma.user.findMany({
          where: { role: 'ADMIN', deletedAt: null },
          select: { id: true },
        });

        if (adminUsers.length > 0) {
          const adminIds = adminUsers.map(a => a.id);
          const notificationTitle =
            params.type === 'SELLER'
              ? `New Seller Registration: ${params.storeName || params.name}`
              : params.type === 'AFFILIATE'
                ? `New Affiliate Application: ${params.name}`
                : `New Customer Registered: ${params.name}`;

          const notificationMsg = `${params.name} (${params.email}) has registered as ${params.role || params.type}.`;
          const notificationLink =
            params.type === 'SELLER'
              ? '/admin-os?tab=sellers'
              : params.type === 'AFFILIATE'
                ? '/admin-os?tab=affiliates'
                : '/admin-os?tab=users';

          await notifyMultiple(adminIds, {
            title: notificationTitle,
            message: notificationMsg,
            link: notificationLink,
            save: true,
          });
        }
      } catch (dbErr) {
        console.error('[admin-registration-alerts] Failed to create in-app notification:', dbErr);
      }
    })();

    // Run both email and in-app notifications concurrently
    await Promise.allSettled([...emailPromises, adminNotificationPromise]);
  } catch (err) {
    console.error('[admin-registration-alerts] Error notifying admin of new registration:', err);
  }
}

// ============================================================================
// NEW ORDER ADMIN ALERT
// ============================================================================

export interface NewOrderAlertParams {
  orderId: string;
  totalAmount: number;
  paymentMethod: string;
  customerName: string;
  customerEmail: string;
  itemCount: number;
  itemsSummary?: string;
  shippingAddress?: string;
}

export function generateAdminNewOrderEmailHtml(
  params: NewOrderAlertParams,
  appUrl: string
): { subject: string; html: string } {
  const shortId = params.orderId.slice(0, 8);
  const subject = `🛍️ New Order #${shortId} placed (${params.totalAmount.toLocaleString()} EGP)`;
  const nowStr = new Date().toLocaleString('en-US', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'full',
    timeStyle: 'medium',
  });
  const adminLink = `${appUrl}/admin-os?tab=orders`;

  const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; padding: 24px; margin: 0;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05);">
    <div style="background: #1e3b8a; color: #ffffff; padding: 28px 24px; text-align: center;">
      <h1 style="margin: 0; font-size: 22px; font-weight: 800;">🛍️ NEW ORDER RECEIVED!</h1>
      <p style="margin: 6px 0 0; opacity: 0.9; font-size: 13px;">Brandyy Order Processing System</p>
    </div>
    <div style="padding: 24px;">
      <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 12px; padding: 16px; margin-bottom: 20px; text-align: center;">
        <span style="font-size: 13px; color: #166534; font-weight: 600; display: block;">Order Total</span>
        <strong style="font-size: 26px; color: #15803d; font-weight: 900;">${params.totalAmount.toLocaleString()} EGP</strong>
      </div>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 20px;">
        <tr><td style="padding: 8px 0; color: #64748b; font-weight: 600; width: 35%;">Order ID:</td><td style="padding: 8px 0; color: #0f172a; font-family: monospace; font-weight: 700;">#${params.orderId}</td></tr>
        <tr><td style="padding: 8px 0; color: #64748b; font-weight: 600;">Customer:</td><td style="padding: 8px 0; color: #0f172a; font-weight: 700;">${params.customerName}</td></tr>
        <tr><td style="padding: 8px 0; color: #64748b; font-weight: 600;">Email:</td><td style="padding: 8px 0; color: #1e3b8a;"><a href="mailto:${params.customerEmail}" style="color: #1e3b8a; text-decoration: none;">${params.customerEmail}</a></td></tr>
        <tr><td style="padding: 8px 0; color: #64748b; font-weight: 600;">Items Count:</td><td style="padding: 8px 0; color: #0f172a;">${params.itemCount} items</td></tr>
        <tr><td style="padding: 8px 0; color: #64748b; font-weight: 600;">Payment Method:</td><td style="padding: 8px 0; color: #0f172a; font-weight: 600;">${params.paymentMethod}</td></tr>
        ${params.shippingAddress ? `<tr><td style="padding: 8px 0; color: #64748b; font-weight: 600; vertical-align: top;">Shipping Address:</td><td style="padding: 8px 0; color: #0f172a;">${params.shippingAddress}</td></tr>` : ''}
        <tr><td style="padding: 8px 0; color: #64748b; font-weight: 600;">Cairo Time:</td><td style="padding: 8px 0; color: #0f172a;">${nowStr}</td></tr>
      </table>
      <div style="text-align: center; margin-top: 24px;">
        <a href="${adminLink}" style="display: inline-block; background: #1e3b8a; color: #ffffff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 13px;">
          View in Admin OS →
        </a>
      </div>
    </div>
  </div>
</body>
</html>`;

  return { subject, html };
}

/** Returns true when the alert reached at least one admin address. Never throws. */
export async function notifyAdminNewOrder(params: NewOrderAlertParams): Promise<boolean> {
  try {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://brandyy.shop';
    const { subject, html } = generateAdminNewOrderEmailHtml(params, appUrl);
    const recipients = await getAdminRecipientEmails();

    const results = await Promise.all(recipients.map(to => sendToAdmin(to, subject, html)));
    return results.some(Boolean);
  } catch (err) {
    console.error('[admin-alerts] Error notifying admin of new order:', err);
    return false;
  }
}

// ============================================================================
// APPLICATION / CRITICAL ERROR ADMIN ALERT
// ============================================================================

export interface ErrorAlertParams {
  message: string;
  stack?: string;
  path?: string;
  userId?: string;
  userEmail?: string;
  context?: string;
}

// Rate limiting map for error alerts: max 1 alert per 2 minutes per unique error
const errorAlertThrottle = new Map<string, number>();

export async function notifyAdminError(params: ErrorAlertParams): Promise<void> {
  try {
    // In local development, do not send actual alert emails to avoid alarming the developer
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        '[admin-alerts] Local dev error intercepted (skipping email alert):',
        params.path,
        params.message
      );
      return;
    }

    const errorKey = `${params.path || ''}:${params.message.slice(0, 100)}`;
    const now = Date.now();
    const lastSent = errorAlertThrottle.get(errorKey);
    if (lastSent && now - lastSent < 120_000) {
      // Throttle duplicates within 2 minutes to prevent email flooding
      return;
    }
    errorAlertThrottle.set(errorKey, now);

    // Prune stale cache entries
    if (errorAlertThrottle.size > 100) {
      for (const [k, time] of errorAlertThrottle.entries()) {
        if (now - time > 300_000) errorAlertThrottle.delete(k);
      }
    }

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://brandyy.shop';
    const nowStr = new Date().toLocaleString('en-US', {
      timeZone: 'Africa/Cairo',
      dateStyle: 'full',
      timeStyle: 'medium',
    });

    const subject = `🚨 Error Alert: ${params.message.slice(0, 50)}`;
    const html = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; padding: 24px; margin: 0;">
  <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #fee2e2; box-shadow: 0 4px 20px rgba(220, 38, 38, 0.08);">
    <div style="background: #b91c1c; color: #ffffff; padding: 28px 24px; text-align: center;">
      <h1 style="margin: 0; font-size: 22px; font-weight: 800;">🚨 SYSTEM ERROR ALERT</h1>
      <p style="margin: 6px 0 0; opacity: 0.9; font-size: 13px;">Brandyy Automated Health Monitor</p>
    </div>
    <div style="padding: 24px;">
      <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 14px; margin-bottom: 20px;">
        <strong style="color: #991b1b; font-size: 13px; display: block; margin-bottom: 6px;">Error Message:</strong>
        <code style="color: #7f1d1d; font-size: 13px; font-family: monospace; word-break: break-all;">${params.message}</code>
      </div>
      <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 20px;">
        ${params.path ? `<tr><td style="padding: 6px 0; color: #64748b; font-weight: 600; width: 30%;">Path / Route:</td><td style="padding: 6px 0; color: #0f172a; font-family: monospace;">${params.path}</td></tr>` : ''}
        ${params.userEmail ? `<tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">Affected User:</td><td style="padding: 6px 0; color: #0f172a;">${params.userEmail}</td></tr>` : ''}
        ${params.context ? `<tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">Context:</td><td style="padding: 6px 0; color: #0f172a;">${params.context}</td></tr>` : ''}
        <tr><td style="padding: 6px 0; color: #64748b; font-weight: 600;">Cairo Time:</td><td style="padding: 6px 0; color: #0f172a;">${nowStr}</td></tr>
      </table>
      ${
        params.stack
          ? `
      <div style="margin-bottom: 20px;">
        <span style="font-size: 12px; font-weight: 600; color: #64748b; display: block; margin-bottom: 6px;">Stack Trace:</span>
        <pre style="background: #1e293b; color: #f8fafc; padding: 12px; border-radius: 8px; font-size: 11px; overflow-x: auto; white-space: pre-wrap; font-family: monospace; margin: 0; max-height: 250px;">${params.stack.slice(0, 1500)}</pre>
      </div>`
          : ''
      }
      <div style="text-align: center; margin-top: 24px;">
        <a href="${appUrl}/admin-os" style="display: inline-block; background: #1e3b8a; color: #ffffff; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 13px;">
          Open Admin OS →
        </a>
      </div>
    </div>
  </div>
</body>
</html>`;

    const recipients = await getAdminRecipientEmails();
    const emailPromises = recipients.map(to => sendToAdmin(to, subject, html));

    await Promise.allSettled(emailPromises);
  } catch (err) {
    console.error('[admin-alerts] Failed to notify admin of error:', err);
  }
}
