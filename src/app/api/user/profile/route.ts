import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getRequestUserId } from '@/lib/mobile-auth';
import { normalizePhoneNumber } from '@/lib/phone-otp';

const select = {
  name: true,
  email: true,
  phone: true,
  avatarUrl: true,
  emailVerified: true,
  phoneVerified: true,
};

// Same fields as the web dashboard's Settings tab (updateProfile server action).
const profileSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  phone: z.string().trim().max(30).nullable().optional(),
  // No length cap: local dev uploads come back as data: URLs (see /api/upload).
  // Disk uploads come back as "/api/files/<name>", which isn't a full URL. Only http(s)
  // otherwise: z.string().url() alone would also accept javascript: URLs.
  avatarUrl: z
    .string()
    .refine(
      v =>
        /^\/api\/files\/[\w-]+(\.\w+)?$/.test(v) ||
        (/^https?:\/\//i.test(v) && z.string().url().safeParse(v).success) ||
        /^data:image\//.test(v),
      { message: 'Invalid url' }
    )
    .nullable()
    .optional(),
});

// GET /api/user/profile — the signed-in user's editable profile
export async function GET(req: Request) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const user = await prisma.user.findUnique({ where: { id: userId }, select });
  if (!user) return NextResponse.json({ message: 'Not found' }, { status: 404 });
  return NextResponse.json({ user });
}

// PATCH /api/user/profile — update name / phone / avatar
export async function PATCH(req: Request) {
  const userId = await getRequestUserId(req);
  if (!userId) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  const parsed = profileSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? 'Invalid input' },
      { status: 400 }
    );
  }
  const { name, phone, avatarUrl } = parsed.data;
  let normalizedPhone: string | null | undefined = undefined;
  let resetPhoneVerification = false;

  if (phone !== undefined) {
    const trimmedPhone = phone?.trim() || '';
    if (trimmedPhone) {
      const parsedPhone = normalizePhoneNumber(trimmedPhone);
      if (!parsedPhone) {
        return NextResponse.json(
          { message: 'Please enter a valid phone number (e.g. 010xxxxxxxx).' },
          { status: 400 }
        );
      }
      normalizedPhone = parsedPhone;
    } else {
      normalizedPhone = null;
    }

    if (typeof prisma.user.findUnique === 'function') {
      const current = await prisma.user.findUnique({
        where: { id: userId },
        select: { phone: true },
      });
      if (!current || current.phone !== normalizedPhone) {
        resetPhoneVerification = true;
      }
    } else {
      resetPhoneVerification = true;
    }
  }

  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      name,
      ...(normalizedPhone !== undefined && { phone: normalizedPhone }),
      ...(resetPhoneVerification && { phoneVerified: null }),
      ...(avatarUrl !== undefined && { avatarUrl }),
    },
    select,
  });
  return NextResponse.json({ user });
}
