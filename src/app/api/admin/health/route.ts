// GET /api/admin/health  — system health snapshot for the admin Health tab
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import type { SessionUser } from '@/types';
import { prisma } from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { listRegisteredHooks } from '@/lib/plugin-hooks';
import { PLATFORM_URL } from '@/lib/constants';
import { checkMetaConversionsToken } from '@/lib/server-events';

async function requireAdmin() {
  const session = await getServerSession(authOptions);
  if (!session || (session.user as SessionUser).role !== 'ADMIN') return null;
  return session.user as SessionUser;
}

async function checkDb(): Promise<{ ok: boolean; latencyMs: number }> {
  const t = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - t };
  } catch {
    return { ok: false, latencyMs: -1 };
  }
}

async function checkRedis(): Promise<{ ok: boolean; latencyMs: number }> {
  if (!process.env.REDIS_URL && !process.env.UPSTASH_REDIS_REST_URL) {
    return { ok: false, latencyMs: -1 };
  }
  const t = Date.now();
  try {
    const pong = await redis.ping();
    return { ok: pong === 'PONG', latencyMs: Date.now() - t };
  } catch {
    return { ok: false, latencyMs: -1 };
  }
}

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });

  const since24h = new Date(Date.now() - 86_400_000);

  const [db, redisCheck, metaToken, pluginsFailed, jobsFailed, webhookErrors, orderStats] =
    await Promise.all([
      checkDb(),
      checkRedis(),
      checkMetaConversionsToken(),
      prisma.plugin.count({ where: { lastTestOk: false } }),
      prisma.jobLog.count({ where: { status: 'failed', createdAt: { gte: since24h } } }),
      prisma.webhookLog.count({ where: { status: 'error', receivedAt: { gte: since24h } } }),
      prisma.order.aggregate({
        _count: { _all: true },
        where: { createdAt: { gte: since24h } },
      }),
    ]);

  // Admin OS → Settings → Email wins over env vars, same as sendEmail().
  const { getSetting } = await import('@/lib/admin-settings-registry');
  const emailProvider = await getSetting<string>('EMAIL_PROVIDER').catch(() => 'resend');
  const smtpHost = (await getSetting<string>('SMTP_HOST').catch(() => '')) || '';
  const resendKey =
    (await getSetting<string>('RESEND_API_KEY').catch(() => '')) ||
    process.env.RESEND_API_KEY ||
    '';
  const emailMode =
    emailProvider === 'smtp' && smtpHost ? 'smtp' : resendKey.startsWith('re_') ? 'resend' : 'none';
  const emailOk = emailMode !== 'none';

  const paymentGateways = {
    stripe: Boolean(process.env.STRIPE_SECRET_KEY),
    paysky: Boolean(process.env.PAYSKY_MERCHANT_ID),
    paymob: Boolean(process.env.PAYMOB_API_KEY),
    fawry: Boolean(process.env.FAWRY_MERCHANT_CODE),
  };

  const configuredGateways = Object.values(paymentGateways).filter(Boolean).length;

  const hooks = listRegisteredHooks();

  return NextResponse.json({
    timestamp: new Date().toISOString(),
    services: {
      database: db,
      redis: redisCheck,
      email: { ok: emailOk, provider: emailMode },
      paymentGateways: {
        ok: configuredGateways > 0,
        configured: configuredGateways,
        detail: paymentGateways,
      },
      // Purchases reach Meta only from the server, so this token has to work.
      metaConversions: {
        ok: metaToken.status === 'ok',
        status: metaToken.status,
        message: metaToken.message,
      },
    },
    metrics: {
      pluginTestFailures: pluginsFailed,
      jobFailures24h: jobsFailed,
      webhookErrors24h: webhookErrors,
      orders24h: orderStats._count._all,
    },
    pluginHooks: hooks,
    env: {
      appUrl: PLATFORM_URL,
      nodeEnv: process.env.NODE_ENV,
    },

    // Legacy shape fields for backward compatibility with MaintenanceTab.tsx
    db: {
      ok: db.ok,
      latencyMs: db.latencyMs,
      message: db.ok ? undefined : 'Database connection failed',
    },
    redis: {
      ok: redisCheck.ok,
      latencyMs: redisCheck.latencyMs,
      message: redisCheck.ok ? undefined : 'Redis connection failed',
    },
    email: {
      configured: emailOk,
      provider: emailMode,
    },
    stripe: {
      configured: paymentGateways.stripe,
    },
    paysky: {
      configured: paymentGateways.paysky,
    },
  });
}
