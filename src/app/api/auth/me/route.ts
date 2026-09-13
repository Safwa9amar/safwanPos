
import { NextResponse } from 'next/server';
import jwt from 'jsonwebtoken';
import { cookies } from 'next/headers';
import prisma from '@/lib/prisma';
import { env } from '@/lib/env';

export async function GET() {
  // `cookies()` returns a Promise in Next 15 and must be awaited.
  const cookieStore = await cookies();
  const token = cookieStore.get('token')?.value;

  if (!token) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  }

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as { userId: string };

    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        createdAt: true,
        updatedAt: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        createdById: true,
        // The shop owner's subscription is the one that governs staff.
        createdBy: {
          select: { subscriptionStatus: true, trialEndsAt: true },
        },
      }
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    /*
     * Report the SHOP's subscription, not the individual's.
     *
     * Staff rows carry the schema defaults (TRIAL, no end date), so showing
     * their own values told a cashier the shop was on an endless trial while
     * the owner's had actually lapsed.
     */
    const { createdBy, ...rest } = user;
    return NextResponse.json({
      user: {
        ...rest,
        subscriptionStatus: createdBy?.subscriptionStatus ?? user.subscriptionStatus,
        trialEndsAt: createdBy?.trialEndsAt ?? user.trialEndsAt,
      },
    });
  } catch (error) {
    console.error('[ME_GET]', error);
    // This could be an expired token
    const response = NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    response.cookies.delete('token');
    return response;
  }
}
