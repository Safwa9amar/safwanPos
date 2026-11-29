
import { NextRequest, NextResponse } from 'next/server';
import * as jose from 'jose';

/**
 * The signing key, resolved once at module load.
 *
 * This must never fall back to an empty key: `new TextEncoder().encode(undefined)`
 * returns a zero-byte array, and HMAC verification with a zero-byte key accepts
 * any token an attacker signs themselves — including `{ role: 'ADMIN' }`. Failing
 * to boot is the correct response to a missing secret.
 */
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error(
    'JWT_SECRET is missing or shorter than 32 characters. Generate one with: openssl rand -base64 48'
  );
}

const encodedSecret = new TextEncoder().encode(JWT_SECRET);

type UserRole = "ADMIN" | "CASHIER" | "PHONE_REPAIR";
type SubscriptionStatus = "TRIAL" | "ACTIVE" | "INACTIVE" | "CANCELED";

/*
 * Route gates, matched by prefix in array order, so a more specific path must
 * be listed BEFORE the prefix it extends (see `/settings/profile`).
 *
 * Note these are UX only. A Server Action is dispatched by action id and never
 * passes through this file, so anything privileged must also assert the role
 * server-side — see `requireRole` in src/lib/auth.ts.
 */
const protectedRoutes: { path: string, roles: UserRole[] }[] = [
    // Everyone may manage their own name and password. This has to precede the
    // `/settings` entry below, which is otherwise a matching prefix — without
    // it a cashier could not change their own password, even though the sidebar
    // offered them the link.
    { path: '/settings/profile', roles: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
    { path: '/inventory', roles: ['ADMIN', 'CASHIER',"PHONE_REPAIR"] },
    { path: '/product-discovery', roles: ['ADMIN', 'CASHIER', "PHONE_REPAIR"] },
    { path: '/pos', roles: ['ADMIN', 'CASHIER', "PHONE_REPAIR"] },
    { path: '/reports', roles: ['ADMIN', "PHONE_REPAIR"] },
    { path: '/stats', roles: ['ADMIN', "PHONE_REPAIR"] },
    { path: '/customers', roles: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
    { path: '/debts', roles: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
    { path: '/suppliers', roles: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
    { path: '/purchases', roles: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
    { path: '/repairs', roles: ['ADMIN', 'PHONE_REPAIR'] },
    { path: '/expenses', roles: ['ADMIN', "PHONE_REPAIR"] },
    { path: '/settings', roles: ['ADMIN',"PHONE_REPAIR"] },
    { path: '/billing', roles: ['ADMIN', 'CASHIER', 'PHONE_REPAIR'] },
    { path: '/income', roles: ['ADMIN',  'PHONE_REPAIR'] },
];

export async function middleware(request: NextRequest) {
  const token = request.cookies.get('token')?.value;
  const { pathname } = request.nextUrl;

  const isAuthPage = pathname.startsWith('/login') || pathname.startsWith('/register') || pathname.startsWith('/forgot-password') || pathname.startsWith('/reset-password');

  if (isAuthPage) {
    if (token) {
      try {
        await jose.jwtVerify(token, encodedSecret);
        // If token is valid, redirect authenticated user away from auth pages
        return NextResponse.redirect(new URL('/home', request.url));
      } catch (error) {
        // Token is invalid, so delete it and allow access to auth page
        const response = NextResponse.next();
        response.cookies.delete('token');
        return response;
      }
    }
    return NextResponse.next();
  }

  const isProtectedRoute = protectedRoutes.some(route => pathname.startsWith(route.path)) || pathname === '/home';
  
  if (isProtectedRoute) {
    if (!token) {
      return NextResponse.redirect(new URL('/login', request.url));
    }

    try {
      const { payload } = await jose.jwtVerify(token, encodedSecret);
      const userRole = payload.role as UserRole;
      
      const matchedRoute = protectedRoutes.find(route => pathname.startsWith(route.path));
      if (matchedRoute && !matchedRoute.roles.includes(userRole)) {
        // If user's role is not authorized for the route, redirect to a safe default page
        return NextResponse.redirect(new URL('/home', request.url)); 
      }
      
      // Subscription Check
      const trialEndsAt = payload.trialEndsAt ? new Date(payload.trialEndsAt as string) : null;
      const subscriptionStatus = payload.subscriptionStatus as SubscriptionStatus;

      const isTrialExpired = subscriptionStatus === 'TRIAL' && trialEndsAt && new Date() > trialEndsAt;
      const isSubscriptionInactive = subscriptionStatus === 'INACTIVE' || subscriptionStatus === 'CANCELED';

      if (isTrialExpired || isSubscriptionInactive) {
          if (pathname !== '/billing' && !pathname.startsWith('/api/auth/logout')) {
              return NextResponse.redirect(new URL('/billing', request.url));
          }
      }

    } catch (error) {
      // Invalid token, redirect to login and clear the cookie
      const response = NextResponse.redirect(new URL('/login', request.url));
      response.cookies.delete('token'); 
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|verify-email).*)',
  ],
};
