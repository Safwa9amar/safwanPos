
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { RATE_LIMITS, checkRateLimits, getClientIp } from '@/lib/rate-limit';

const ResetSchema = z.object({
  token: z.string().min(1).max(500),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(200, 'Password must be at most 200 characters'),
});

export async function POST(req: NextRequest) {
  try {
    const limited = checkRateLimits([
      {
        key: `reset-password:ip:${getClientIp(req)}`,
        ...RATE_LIMITS.TOKEN_REDEEM_PER_IP,
      },
    ]);
    if (limited) return limited;

    const body = await req.json();
    const validated = ResetSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
    }

    const { token, password } = validated.data;

    const user = await prisma.user.findFirst({
      where: {
        passwordResetToken: token,
        passwordResetTokenExpires: {
          gte: new Date(),
        },
      },
    });

    if (!user) {
      return NextResponse.json({ error: 'Invalid or expired password reset token.' }, { status: 400 });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        passwordResetToken: null,
        passwordResetTokenExpires: null,
      },
    });

    return NextResponse.json({ message: 'Password has been reset successfully.' });
  } catch (error) {
    console.error('[RESET_PASSWORD_POST]', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
