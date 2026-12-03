import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getRequestUserId } from '@/lib/mobile-auth';
import { rateLimit } from '@/lib/rateLimit';
import { normalizePhoneNumber } from '@/lib/phone-otp';

/**
 * Saves an unverified phone number for an already email-verified account (e.g. Google/Apple OAuth)
 * so the user can proceed while their profile clearly marks the phone as Not Verified.
 */
export async function POST(req: NextRequest) {
  try {
    const rl = await rateLimit(req, { windowMs: 15 * 60 * 1000, maxRequests: 10 });
    if (rl.limited) {
      return NextResponse.json(
        { message: 'Too many attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const userId = await getRequestUserId(req);
    if (!userId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const body = (await req.json().catch(() => ({}))) as { phone?: string };
    const normalizedPhone = normalizePhoneNumber(body.phone || '');
    if (!normalizedPhone) {
      return NextResponse.json(
        { message: 'Please enter a valid phone number (e.g. 010xxxxxxxx).' },
        { status: 400 }
      );
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, phone: true, phoneVerified: true, emailVerified: true, deletedAt: true },
    });
    if (!user || user.deletedAt) {
      return NextResponse.json({ message: 'User not found' }, { status: 404 });
    }
    if (!user.emailVerified) {
      return NextResponse.json(
        { message: 'Please verify your email link first, or verify your phone with a code.' },
        { status: 400 }
      );
    }

    const phoneChanged = normalizedPhone !== user.phone;
    await prisma.user.update({
      where: { id: userId },
      data: {
        phone: normalizedPhone,
        ...(phoneChanged ? { phoneVerified: null } : {}),
      },
    });

    return NextResponse.json(
      {
        ok: true,
        phone: normalizedPhone,
        phoneVerified: !phoneChanged && Boolean(user.phoneVerified),
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('[phone/save-unverified] error:', err);
    return NextResponse.json({ message: 'Internal Server Error' }, { status: 500 });
  }
}
