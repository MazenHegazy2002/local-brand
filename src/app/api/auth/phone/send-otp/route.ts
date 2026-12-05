import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getRequestUserId } from '@/lib/mobile-auth';
import { rateLimit } from '@/lib/rateLimit';
import {
  createPhoneOtp,
  isReviewTestPhone,
  normalizePhoneNumber,
  sendPhoneOtpMessage,
  verifyPendingPhoneToken,
  type OtpChannel,
} from '@/lib/phone-otp';

export async function POST(req: NextRequest) {
  try {
    const rl = await rateLimit(req, { windowMs: 15 * 60 * 1000, maxRequests: 10 });
    if (rl.limited) {
      return NextResponse.json(
        { message: 'Too many verification attempts. Please try again later.' },
        { status: 429 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      phone?: string;
      channel?: string;
      pendingToken?: string;
    };

    const authedUserId = await getRequestUserId(req);
    const pendingUserId = body.pendingToken ? verifyPendingPhoneToken(body.pendingToken) : null;
    const userId = authedUserId || pendingUserId;
    if (!userId) {
      return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, phone: true, deletedAt: true },
    });
    if (!user || user.deletedAt) {
      return NextResponse.json({ message: 'User not found' }, { status: 404 });
    }

    const rawPhone =
      typeof body.phone === 'string' && body.phone.trim() ? body.phone : user.phone || '';
    const normalizedPhone = normalizePhoneNumber(rawPhone);
    if (!normalizedPhone) {
      return NextResponse.json(
        { message: 'Please enter a valid phone number (e.g. 010xxxxxxxx).' },
        { status: 400 }
      );
    }

    // Prevent another account from hijacking an already-verified number
    const taken = isReviewTestPhone(normalizedPhone)
      ? null
      : await prisma.user.findFirst({
          where: {
            id: { not: userId },
            phone: normalizedPhone,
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

    const channel: OtpChannel = body.channel === 'sms' ? 'sms' : 'whatsapp';
    const otpRes = await createPhoneOtp(userId, normalizedPhone);
    if (!otpRes.ok) {
      return NextResponse.json(
        { message: otpRes.error, retryAfterSec: otpRes.retryAfterSec },
        { status: 429 }
      );
    }

    // The review test number gets its fixed code without a message.
    const delivery = isReviewTestPhone(normalizedPhone)
      ? { sent: true, channel }
      : await sendPhoneOtpMessage(normalizedPhone, otpRes.code, channel);

    return NextResponse.json(
      {
        ok: true,
        sent: delivery.sent,
        channel: delivery.channel,
        phone: normalizedPhone,
        fallbackToEmail: !delivery.sent,
        message: delivery.sent
          ? `Activation code sent via ${delivery.channel === 'sms' ? 'SMS' : 'WhatsApp'}.`
          : 'Could not reach WhatsApp/SMS gateway right now. Please try SMS or use email verification.',
      },
      { status: 200 }
    );
  } catch (err) {
    console.error('[phone/send-otp] error:', err);
    return NextResponse.json({ message: 'Internal Server Error' }, { status: 500 });
  }
}
