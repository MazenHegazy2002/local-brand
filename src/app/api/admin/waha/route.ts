import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { formatPhoneForWhatsApp, normalizePhoneNumber, sendPhoneOtpMessage } from '@/lib/phone-otp';

async function requireFullAdmin() {
  const session = await getServerSession(authOptions);
  const userId = (session?.user as { id?: string } | undefined)?.id;
  if (!userId) return false;
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, deletedAt: true },
  });
  return Boolean(user && !user.deletedAt && user.role === 'ADMIN');
}

function getWahaConfig() {
  const url = process.env.WAHA_URL?.trim().replace(/\/$/, '') || '';
  const apiKey = process.env.WAHA_API_KEY?.trim() || '';
  const session = process.env.WAHA_SESSION?.trim() || 'default';
  const smsGatewayConfigured = Boolean(process.env.SMS_GATEWAY_URL?.trim());
  return { url, apiKey, session, smsGatewayConfigured };
}

function wahaHeaders(apiKey: string, extra?: Record<string, string>): Record<string, string> {
  return {
    ...(apiKey ? { 'X-Api-Key': apiKey } : {}),
    ...extra,
  };
}

export async function GET() {
  if (!(await requireFullAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  const { url, apiKey, session, smsGatewayConfigured } = getWahaConfig();

  const [totalBuyers, verifiedPhones, unverifiedPhones, missingPhones] = await Promise.all([
    prisma.user.count({ where: { role: 'BUYER', deletedAt: null } }),
    prisma.user.count({ where: { role: 'BUYER', deletedAt: null, phoneVerified: { not: null } } }),
    prisma.user.count({
      where: { role: 'BUYER', deletedAt: null, phone: { not: null }, phoneVerified: null },
    }),
    prisma.user.count({ where: { role: 'BUYER', deletedAt: null, phone: null } }),
  ]);

  const stats = { totalBuyers, verifiedPhones, unverifiedPhones, missingPhones };

  if (!url) {
    return NextResponse.json({
      configured: false,
      reachable: false,
      sessionName: session,
      status: 'NOT_CONFIGURED',
      engine: null,
      me: null,
      uptimeMs: null,
      smsGatewayConfigured,
      stats,
      error: 'WAHA_URL is not configured in the server environment.',
    });
  }

  try {
    const [statusRes, sessionRes] = await Promise.all([
      fetch(`${url}/api/server/status`, {
        headers: wahaHeaders(apiKey),
        signal: AbortSignal.timeout(5000),
      }),
      fetch(`${url}/api/sessions/${encodeURIComponent(session)}`, {
        headers: wahaHeaders(apiKey),
        signal: AbortSignal.timeout(5000),
      }),
    ]);

    const serverJson = statusRes.ok ? await statusRes.json().catch(() => null) : null;
    const sessionJson = sessionRes.ok ? await sessionRes.json().catch(() => null) : null;

    if (!statusRes.ok && sessionRes.status !== 404) {
      return NextResponse.json({
        configured: true,
        reachable: false,
        sessionName: session,
        status: 'OFFLINE',
        engine: null,
        me: null,
        uptimeMs: null,
        smsGatewayConfigured,
        stats,
        error: `WAHA server returned HTTP ${statusRes.status}`,
      });
    }

    return NextResponse.json({
      configured: true,
      reachable: true,
      sessionName: session,
      status: sessionRes.status === 404 ? 'STOPPED' : sessionJson?.status || 'STOPPED',
      engine: sessionJson?.engine?.engine || 'NOWEB',
      me: sessionJson?.me
        ? {
            id: String(sessionJson.me.id || ''),
            pushName: sessionJson.me.pushName ? String(sessionJson.me.pushName) : null,
          }
        : null,
      uptimeMs: typeof serverJson?.uptime === 'number' ? serverJson.uptime : null,
      smsGatewayConfigured,
      stats,
    });
  } catch (err) {
    return NextResponse.json({
      configured: true,
      reachable: false,
      sessionName: session,
      status: 'OFFLINE',
      engine: null,
      me: null,
      uptimeMs: null,
      smsGatewayConfigured,
      stats,
      error: err instanceof Error ? err.message : 'Could not reach WAHA gateway.',
    });
  }
}

export async function POST(req: NextRequest) {
  if (!(await requireFullAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    action?: string;
    phone?: string;
    channel?: string;
    message?: string;
  };

  const { url, apiKey, session } = getWahaConfig();
  const action = body.action;

  if (!action) {
    return NextResponse.json({ error: 'Missing action' }, { status: 400 });
  }

  if (action === 'test-send') {
    const normalized = normalizePhoneNumber(body.phone || '');
    if (!normalized) {
      return NextResponse.json(
        { error: 'Please enter a valid phone number (e.g. 010xxxxxxxx).' },
        { status: 400 }
      );
    }

    const channel = body.channel === 'sms' ? 'sms' : 'whatsapp';
    const customMsg = typeof body.message === 'string' ? body.message.trim() : '';

    if (channel === 'whatsapp' && customMsg) {
      if (!url) {
        return NextResponse.json({ error: 'WAHA_URL is not configured.' }, { status: 400 });
      }
      try {
        const res = await fetch(`${url}/api/sendText`, {
          method: 'POST',
          headers: wahaHeaders(apiKey, { 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            session,
            chatId: formatPhoneForWhatsApp(normalized),
            text: customMsg,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          return NextResponse.json(
            { ok: false, sent: false, error: `WAHA HTTP ${res.status}: ${text.slice(0, 120)}` },
            { status: 502 }
          );
        }
        return NextResponse.json({ ok: true, sent: true, channel: 'whatsapp', phone: normalized });
      } catch (err) {
        return NextResponse.json(
          {
            ok: false,
            sent: false,
            error: err instanceof Error ? err.message : 'WAHA request failed',
          },
          { status: 502 }
        );
      }
    }

    const result = await sendPhoneOtpMessage(normalized, '482910', channel);
    if (!result.sent) {
      return NextResponse.json(
        { ok: false, sent: false, channel: result.channel, error: result.error || 'Send failed' },
        { status: 502 }
      );
    }
    return NextResponse.json({
      ok: true,
      sent: true,
      channel: result.channel,
      phone: normalized,
    });
  }

  if (!url) {
    return NextResponse.json({ error: 'WAHA_URL is not configured.' }, { status: 400 });
  }

  try {
    if (action === 'start') {
      const createRes = await fetch(`${url}/api/sessions`, {
        method: 'POST',
        headers: wahaHeaders(apiKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ name: session, start: true }),
        signal: AbortSignal.timeout(8000),
      });
      if (!createRes.ok) {
        const startRes = await fetch(`${url}/api/sessions/${encodeURIComponent(session)}/start`, {
          method: 'POST',
          headers: wahaHeaders(apiKey),
          signal: AbortSignal.timeout(8000),
        });
        if (!startRes.ok) {
          const errText = await startRes.text().catch(() => '');
          return NextResponse.json(
            {
              error: `Failed to start session (HTTP ${startRes.status}): ${errText.slice(0, 120)}`,
            },
            { status: 502 }
          );
        }
      }
      return NextResponse.json({ ok: true, action: 'start' });
    }

    if (action === 'restart' || action === 'stop' || action === 'logout') {
      const res = await fetch(`${url}/api/sessions/${encodeURIComponent(session)}/${action}`, {
        method: 'POST',
        headers: wahaHeaders(apiKey),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return NextResponse.json(
          { error: `WAHA ${action} failed (HTTP ${res.status}): ${errText.slice(0, 120)}` },
          { status: 502 }
        );
      }
      return NextResponse.json({ ok: true, action });
    }

    if (action === 'pairing-code') {
      const normalized = normalizePhoneNumber(body.phone || '');
      if (!normalized) {
        return NextResponse.json(
          { error: 'Please enter a valid WhatsApp phone number (e.g. 010xxxxxxxx).' },
          { status: 400 }
        );
      }
      const phoneNumber = normalized.replace(/^\+/, '');
      const res = await fetch(`${url}/api/${encodeURIComponent(session)}/auth/request-code`, {
        method: 'POST',
        headers: wahaHeaders(apiKey, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ phoneNumber }),
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return NextResponse.json(
          { error: data?.message || `Failed to request pairing code (HTTP ${res.status})` },
          { status: 502 }
        );
      }
      return NextResponse.json({ ok: true, code: data?.code || null });
    }

    return NextResponse.json({ error: `Unsupported action: ${action}` }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to communicate with WAHA.' },
      { status: 502 }
    );
  }
}
