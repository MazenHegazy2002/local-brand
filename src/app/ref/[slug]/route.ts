// src/app/ref/[slug]/route.ts
// Sets the referral cookie and redirects home.
//
// This must be a Route Handler, not a page: Next.js only allows cookies to be
// written from Route Handlers and Server Actions. The previous page.tsx called
// cookies().set() during render, which threw for every ACTIVE affiliate's link
// ("An error occurred in the Server Components render").
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAffiliateReferralBaseUrl } from '@/lib/affiliate';

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const code = slug.toUpperCase();

  // Redirect to the public base URL rather than req.url, which can carry the
  // internal host when running behind nginx.
  const res = NextResponse.redirect(new URL('/', getAffiliateReferralBaseUrl()));

  // Only attribute to affiliates that are approved and active.
  const affiliate = await prisma.affiliate.findUnique({
    where: { referralSlug: code },
    select: { status: true },
  });

  if (affiliate?.status === 'ACTIVE') {
    res.cookies.set('brandy_ref', code, {
      maxAge: 60 * 60 * 24 * 30, // 30 days
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      sameSite: 'lax',
    });
  }

  return res;
}
