import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { env } from '@/lib/env';

export async function POST() {
  try {
    const cookieStore = await cookies();
    // Delete with the same attributes the cookie was set with. A mismatch on
    // path / sameSite / secure can leave the browser holding a second cookie
    // that never gets cleared, so the "logout" silently does nothing.
    cookieStore.set({
      name: 'token',
      value: '',
      httpOnly: true,
      secure: env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    cookieStore.delete({ name: 'token', path: '/', sameSite: 'lax' });

    return NextResponse.json({ message: 'Logged out' });
  } catch (error) {
    console.error('[LOGOUT_POST]', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
