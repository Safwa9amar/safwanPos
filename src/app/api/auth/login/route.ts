import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';
import {
  RATE_LIMITS,
  clearRateLimit,
  getClientIp,
  peekRateLimit,
  rateLimitResponse,
  recordFailure,
} from '@/lib/rate-limit';

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1, 'Password is required').max(200),
  rememberMe: z.boolean().optional(),
});

/**
 * A real bcrypt hash (cost 10) of a value nobody knows.
 *
 * When the email does not exist we still run `bcrypt.compare` against this so
 * that the response time for an unknown user matches the response time for a
 * known user with a wrong password (~100ms, not ~1ms). Without it the endpoint
 * is a user-enumeration oracle that a stopwatch can read.
 *
 * It must be generated at the same cost factor as the hashes in the database
 * (see the `bcrypt.hash(password, 10)` calls in register / reset-password) or
 * the timings diverge again.
 */
const DUMMY_PASSWORD_HASH =
  '$2a$10$LvWtCaMMuoZZqA43KODSIuTB8eNoZ9pU9KnqLYgbtyJ5vVZW0xvxq';

/**
 * The single response returned for every credential failure.
 *
 * Unknown email, wrong password — identical status, identical body. Any
 * variation here hands an attacker a free account-existence check.
 */
function invalidCredentials() {
  return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const validated = LoginSchema.safeParse(body);

    if (!validated.success) {
      return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
    }

    const { email, password, rememberMe } = validated.data;
    const normalisedEmail = email.trim().toLowerCase();

    /*
     * Throttle by IP (one attacker, many accounts) and by email (a botnet,
     * one account). Both are needed: either alone is sidestepped by varying
     * the other dimension.
     *
     * Only FAILURES count, and a correct password clears the record. Counting
     * every attempt locked real shops out of their own tills: a shop's
     * terminals all share one public address behind NAT, so ordinary morning
     * sign-ins exhausted the allowance before anyone had mistyped anything.
     */
    const ipKey = `login:ip:${getClientIp(req)}`;
    const emailKey = `login:email:${normalisedEmail}`;

    for (const [key, options] of [
      [ipKey, RATE_LIMITS.LOGIN_PER_IP],
      [emailKey, RATE_LIMITS.LOGIN_PER_EMAIL],
    ] as const) {
      const check = peekRateLimit(key, options);
      if (!check.ok) return rateLimitResponse(check);
    }

    const noteFailure = () => {
      recordFailure(ipKey, RATE_LIMITS.LOGIN_PER_IP);
      recordFailure(emailKey, RATE_LIMITS.LOGIN_PER_EMAIL);
    };

    const user = await prisma.user.findUnique({
      where: { email },
    });

    // Always spend the bcrypt time, present or not. Note the comparison is
    // done BEFORE any check of `emailVerified`, so an unverified account is
    // indistinguishable from a non-existent one to anyone without the password.
    const isPasswordValid = await bcrypt.compare(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH
    );

    if (!user || !isPasswordValid) {
      noteFailure();
      return invalidCredentials();
    }

    // Only now — with the password proven correct — is it safe to tell the
    // caller that the account exists but is unverified.
    if (!user.emailVerified) {
      // The password was right, so this is not a credential-guessing attempt
      // and must not count against the allowance.
      clearRateLimit(emailKey);
      return NextResponse.json(
        { error: 'Please verify your email before logging in.' },
        { status: 403 }
      );
    }

    // Correct password: forget any earlier fumbles for this account.
    clearRateLimit(emailKey);

    /*
     * The subscription belongs to the SHOP, not to the person signing in.
     *
     * Putting the individual's own status in the token broke this in both
     * directions. Staff accounts are created with the schema defaults — status
     * TRIAL and a null `trialEndsAt` — and the paywall only treats a trial as
     * expired when that date exists and has passed, so a cashier was never
     * paywalled at all: an owner whose own trial had lapsed could simply log in
     * as one of their staff and carry on against the same data. And in the
     * other direction, a paid-up owner's staff would have been blocked the
     * moment their own placeholder trial was given a date.
     *
     * Resolving the owner here fixes both, and keeps the middleware — which
     * runs on the edge and cannot reach the database — working unchanged.
     */
    const tenantOwner = user.createdById
      ? await prisma.user.findUnique({
          where: { id: user.createdById },
          select: { subscriptionStatus: true, trialEndsAt: true },
        })
      : user;

    const token = jwt.sign(
      {
        userId: user.id,
        role: user.role,
        name: user.name,
        email: user.email,
        subscriptionStatus: tenantOwner?.subscriptionStatus ?? user.subscriptionStatus,
        trialEndsAt: (tenantOwner?.trialEndsAt ?? user.trialEndsAt)?.toISOString(),
      },
      env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    const cookieStore = await cookies();
    cookieStore.set({
      name: 'token',
      value: token,
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      // `lax` still sends the cookie on top-level navigations back into the
      // app, but not on cross-site POSTs, which is the CSRF-relevant case.
      sameSite: 'lax',
      path: '/',
      ...(rememberMe ? { maxAge: 60 * 60 * 24 * 7 } : {}), // 7 days if rememberMe is true
    });

    /*
     * Return an explicit allowlist, not "everything except the password".
     *
     * The spread form also handed the browser `passwordResetToken` and
     * `emailVerificationToken`. Those are account-recovery credentials: any
     * log, proxy or browser extension that captured a login response captured
     * a working password-reset link with it.
     */
    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        emailVerified: user.emailVerified,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
        createdById: user.createdById,
        subscriptionStatus: user.subscriptionStatus,
        trialEndsAt: user.trialEndsAt,
      },
    });
  } catch (error) {
    console.error('[LOGIN_POST]', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
