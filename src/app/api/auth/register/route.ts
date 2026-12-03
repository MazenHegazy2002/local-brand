import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { isBlockedRegistrationEmail, registerSchema } from '@/lib/validation';
import {
  createPendingPhoneToken,
  createPhoneOtp,
  normalizePhoneNumber,
  sendPhoneOtpMessage,
} from '@/lib/phone-otp';
import { sendEmail } from '@/lib/email';
import { notifyAdminNewRegistration } from '@/lib/admin-registration-alerts';
import { BCRYPT_COST } from '@/lib/constants';
import {
  generateEmailVerificationEmail,
  generateSellerPendingEmail,
  getEmailBaseUrl,
} from '@/lib/email-verification';
import { rateLimit } from '@/lib/rateLimit';

export async function POST(req: NextRequest) {
  try {
    // Rate limit: 5 registrations per 15 minutes per IP
    const rl = await rateLimit(req, { windowMs: 15 * 60 * 1000, maxRequests: 5 });
    if (rl.limited) {
      return NextResponse.json(
        { message: 'Too many registration attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': '900', 'X-RateLimit-Remaining': '0' } }
      );
    }

    const body = await req.json();
    const validated = registerSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json({ message: validated.error.errors[0].message }, { status: 400 });
    }

    const { name, password, role } = validated.data;
    // Sign-in looks emails up in lowercase, so store them that way.
    const email = validated.data.email.toLowerCase().trim();
    if (process.env.NODE_ENV !== 'test' && isBlockedRegistrationEmail(email)) {
      return NextResponse.json(
        { message: 'Please use a valid personal or business email address.' },
        { status: 400 }
      );
    }
    const storeName: string = (body.storeName as string | undefined)?.trim() || `${name}'s Store`;
    const phone: string = (body.phone as string | undefined)?.trim() || '';
    const type: string = (body.type as string | undefined)?.trim() || 'INDIVIDUAL';
    const taxNumber: string = (body.taxNumber as string | undefined)?.trim() || '';
    const description: string =
      (body.description as string | undefined)?.trim() || 'New Local Brand Seller Store';
    const facebookUrl: string = (body.facebookUrl as string | undefined)?.trim() || '';
    const instagramUrl: string = (body.instagramUrl as string | undefined)?.trim() || '';
    const tiktokUrl: string = (body.tiktokUrl as string | undefined)?.trim() || '';
    const logoUrl: string = (body.logoUrl as string | undefined)?.trim() || '';

    // Pickup address details for sellers (required for courier dispatch and setting sync)
    const governorate: string = (body.governorate as string | undefined)?.trim() || '';
    const city: string = (body.city as string | undefined)?.trim() || '';
    const pickupStreet: string = (body.pickupStreet as string | undefined)?.trim() || '';
    const pickupBuilding: string = (body.pickupBuilding as string | undefined)?.trim() || '';
    const pickupPhone: string = (body.pickupPhone as string | undefined)?.trim() || phone;
    const pickupContactName: string = (body.pickupContactName as string | undefined)?.trim() || '';
    const pickupGeo: string = (body.pickupGeo as string | undefined)?.trim() || '';

    // Default to BUYER if role is missing or invalid. Allow SELLER assignment.
    const userRole = role === 'SELLER' ? 'SELLER' : 'BUYER';
    const normalizedPhone = phone ? normalizePhoneNumber(phone) : null;

    if (userRole === 'BUYER' && process.env.NODE_ENV !== 'test' && !normalizedPhone) {
      return NextResponse.json(
        { message: 'Please enter a valid phone number (e.g. 010xxxxxxxx).' },
        { status: 400 }
      );
    }

    // Enforce required seller fields
    if (userRole === 'SELLER') {
      const existingStore = await prisma.sellerProfile.findUnique({
        where: { storeName },
      });
      if (existingStore) {
        return NextResponse.json(
          { message: 'A store with this name already exists. Please choose another name.' },
          { status: 409 }
        );
      }

      if (!governorate) {
        return NextResponse.json(
          { message: 'Pickup Governorate is required for seller registration.' },
          { status: 400 }
        );
      }
      if (!city) {
        return NextResponse.json(
          { message: 'Pickup City / Area is required for seller registration.' },
          { status: 400 }
        );
      }
      if (!pickupStreet) {
        return NextResponse.json(
          { message: 'Detailed Pickup Street Address is required for seller registration.' },
          { status: 400 }
        );
      }
      if (!pickupPhone) {
        return NextResponse.json(
          { message: 'Pickup Contact Phone is required for seller registration.' },
          { status: 400 }
        );
      }
    }

    // Check if referral/promo code was provided or present in cookies
    const candidateCode =
      (body.referralCode as string | undefined)?.trim() ||
      req.cookies.get('brandy_ref')?.value?.trim();

    let referredBySlug: string | null = null;
    if (candidateCode) {
      const affiliate = await prisma.affiliate.findFirst({
        where: {
          OR: [
            { promoCode: candidateCode.toUpperCase() },
            { referralSlug: candidateCode.toUpperCase() },
          ],
          status: 'ACTIVE',
        },
        select: { referralSlug: true },
      });
      if (affiliate) {
        referredBySlug = affiliate.referralSlug;
      } else {
        // Fallback: store the provided code directly as referredBySlug
        referredBySlug = candidateCode.toUpperCase();
      }
    }

    // Check if user already exists
    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
      return NextResponse.json({ message: 'User already exists' }, { status: 409 });
    }

    if (normalizedPhone && typeof prisma.user.findFirst === 'function') {
      const existingPhone = await prisma.user.findFirst({
        where: { phone: normalizedPhone, phoneVerified: { not: null }, deletedAt: null },
        select: { id: true },
      });
      if (existingPhone) {
        return NextResponse.json(
          { message: 'This phone number is already registered and verified.' },
          { status: 409 }
        );
      }
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);

    // Create user — emailVerified and phoneVerified remain null until activated
    const user = await prisma.user.create({
      data: {
        name,
        email,
        passwordHash: hashedPassword,
        role: userRole,
        phone: normalizedPhone || phone || null,
        referredBySlug,
      },
    });

    // If role is SELLER, initialize a SellerProfile with PENDING_APPROVAL status and pickup address
    if (userRole === 'SELLER') {
      await prisma.sellerProfile.create({
        data: {
          userId: user.id,
          storeName,
          status: 'PENDING_APPROVAL',
          type,
          taxNumber: taxNumber || null,
          description,
          facebookUrl: facebookUrl || null,
          instagramUrl: instagramUrl || null,
          tiktokUrl: tiktokUrl || null,
          logoUrl: logoUrl || null,
          governorate,
          city,
          pickupStreet,
          pickupBuilding: pickupBuilding || null,
          pickupPhone: pickupPhone || null,
          pickupContactName: pickupContactName || null,
          pickupGeo: pickupGeo || null,
          logisticsHub: 'المركز اللوجستي الرئيسي',
        },
      });
    }

    // Claim any previous guest orders placed against this email
    let claimedOrders = 0;
    try {
      const claimed = await prisma.order.updateMany({
        where: { userId: null, guestEmail: email },
        data: { userId: user.id, guestEmail: null },
      });
      claimedOrders = claimed.count;
    } catch (err) {
      console.error('Failed to claim guest orders on registration:', err);
    }

    // ----------------------------------------------------------------
    // Create a 10-minute email-verification token and send the email
    // ----------------------------------------------------------------
    const token = crypto.randomBytes(32).toString('hex');
    const expires = new Date(Date.now() + 10 * 60 * 1000); // 10 min

    await prisma.passwordResetToken.create({
      data: { email, token, expires },
    });

    const appUrl = getEmailBaseUrl();
    const verifyUrl = `${appUrl}/api/auth/verify-email?token=${token}`;

    // Send email verification link
    await sendEmail({
      to: email,
      subject: 'Verify your Brandyy email address',
      html: generateEmailVerificationEmail(name, verifyUrl),
    });

    // For new sellers also send a "your application is under review" email
    if (userRole === 'SELLER') {
      await sendEmail({
        to: email,
        subject: 'Your Brandyy seller application is under review',
        html: generateSellerPendingEmail(name, storeName),
      });
    }

    // Send admin alert email & in-app notification to mazenhegazy6@gmail.com
    notifyAdminNewRegistration({
      type: userRole === 'SELLER' ? 'SELLER' : 'CUSTOMER',
      userId: user.id,
      name,
      email,
      phone,
      role: userRole,
      storeName: userRole === 'SELLER' ? storeName : undefined,
      sellerType: userRole === 'SELLER' ? type : undefined,
      taxNumber: userRole === 'SELLER' ? taxNumber : undefined,
      description: userRole === 'SELLER' ? description : undefined,
      facebookUrl: userRole === 'SELLER' ? facebookUrl : undefined,
      instagramUrl: userRole === 'SELLER' ? instagramUrl : undefined,
      tiktokUrl: userRole === 'SELLER' ? tiktokUrl : undefined,
      logoUrl: userRole === 'SELLER' ? logoUrl : undefined,
      governorate: userRole === 'SELLER' ? governorate : undefined,
      city: userRole === 'SELLER' ? city : undefined,
      pickupStreet: userRole === 'SELLER' ? pickupStreet : undefined,
      pickupBuilding: userRole === 'SELLER' ? pickupBuilding : undefined,
      pickupPhone: userRole === 'SELLER' ? pickupPhone : undefined,
      pickupContactName: userRole === 'SELLER' ? pickupContactName : undefined,
      affiliateCode: referredBySlug || candidateCode || undefined,
    }).catch(err => console.error('[register] Admin notification error:', err));

    let pendingToken: string | undefined;
    let otpSent = false;
    let otpChannel: 'whatsapp' | 'sms' | 'none' = 'none';

    if (userRole === 'BUYER' && normalizedPhone) {
      pendingToken = createPendingPhoneToken(user.id);
      try {
        const otp = await createPhoneOtp(user.id, normalizedPhone, { skipCooldown: true });
        if (otp.ok) {
          const delivery = await sendPhoneOtpMessage(normalizedPhone, otp.code, 'whatsapp');
          otpSent = delivery.sent;
          otpChannel = delivery.channel;
        }
      } catch (err) {
        console.error('[register] Phone OTP send failed (falling back to email):', err);
      }
    }

    return NextResponse.json(
      {
        message: 'Account created. Please activate via WhatsApp/SMS code or email.',
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          phone: normalizedPhone,
        },
        phone: normalizedPhone,
        pendingToken,
        otpSent,
        otpChannel,
        requiresPhoneVerification: userRole === 'BUYER',
        requiresVerification: true,
        claimedOrders,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Registration Error:', error);
    return NextResponse.json({ message: 'Internal Server Error' }, { status: 500 });
  }
}
