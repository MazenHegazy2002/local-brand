import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getRequestUserId } from '@/lib/mobile-auth';
import { rateLimit } from '@/lib/rateLimit';
import { isReviewTestPhone, verifyPendingPhoneToken, verifyPhoneOtp } from '@/lib/phone-otp';

export async function POST(req: NextRequest) {
  try {
    const rl = await rateLimit(req, { windowMs: 15 * 60 * 1000, maxRequests: 15 });
    if (rl.limited) {
      return NextResponse.json(
        { message: 'Too many verification attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      code?: string;
      pendingToken?: string;
    };

    const authedUserId = await getRequestUserId(req);
    const pendingUserId = body.pendingToken ? verifyPendingPhoneToken(body.pendingToken) : null;
    const userId = authedUserId || pendingUserId;
    if (!userId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const existing = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, emailVerified: true, deletedAt: true },
    });
    if (!existing || existing.deletedAt) {
      return NextResponse.json({ message: 'User not found' }, { status: 404 });
    }

    const verified = await verifyPhoneOtp(userId, body.code || '');
    if (!verified.ok) {
      return NextResponse.json({ message: verified.error }, { status: 400 });
    }

    const taken = isReviewTestPhone(verified.phone)
      ? null
      : await prisma.user.findFirst({
          where: {
            id: { not: userId },
            phone: verified.phone,
            phoneVerified: { not: null },
            deletedAt: null,
          },
          select: { id: true },
        });
    if (taken) {
      return NextResponse.json(
        { message: 'This phone number is already verified on another account.' },
        { status: 409 }
      );
    }

    const now = new Date();
    await prisma.user.update({
      where: { id: userId },
      data: {
        phone: verified.phone,
        phoneVerified: now,
        ...(existing.emailVerified ? {} : { emailVerified: now }),
      },
    });

    return NextResponse.json(
      {
        ok: true,
        phone: verified.phone,
        phoneVerified: true,
        emailVerified: true,
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('[phone/verify-otp] error:', err);
    return NextResponse.json({ message: 'Internal Server Error' }, { status: 500 });
  }
}
