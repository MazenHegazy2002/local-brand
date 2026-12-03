import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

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

export async function GET() {
  if (!(await requireFullAdmin())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }

  const url = process.env.WAHA_URL?.trim().replace(/\/$/, '') || '';
  const apiKey = process.env.WAHA_API_KEY?.trim() || '';
  const session = process.env.WAHA_SESSION?.trim() || 'default';

  if (!url) {
    return NextResponse.json({ error: 'WAHA_URL is not configured' }, { status: 503 });
  }

  try {
    const res = await fetch(`${url}/api/${encodeURIComponent(session)}/auth/qr?format=image`, {
      headers: {
        Accept: 'image/png',
        ...(apiKey ? { 'X-Api-Key': apiKey } : {}),
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `QR code unavailable (HTTP ${res.status})` },
        { status: res.status === 404 ? 404 : 503 }
      );
    }

    const buf = await res.arrayBuffer();
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to fetch QR code' },
      { status: 503 }
    );
  }
}
