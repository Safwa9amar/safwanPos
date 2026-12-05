"use client";


import React from 'react';
import { useAuth } from '@/context/auth-context';
import { usePathname, useRouter } from 'next/navigation';
import { Icons } from '@/components/icons';
import { useTranslation } from '@/hooks/use-translation';
import { isLocallyLocked } from '@/lib/offline/local-lock';

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, authStatus } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation();
  // Read after mount: the flag lives in localStorage, which the server render does not have.
  // Until it has been read the loader shows, so a locked till never flashes the page for a frame.
  const [lock, setLock] = React.useState<"unknown" | "locked" | "open">("unknown");

  React.useEffect(() => {
    if (!loading && !user && authStatus === 'signed_out') {
      router.push('/login');
    }
  }, [user, loading, authStatus, router]);

  React.useEffect(() => {
    const now = isLocallyLocked() && pathname !== '/lock';
    setLock(now ? "locked" : "open");
    if (now) router.replace('/lock');
  }, [pathname, router]);

  if (!loading && !user && authStatus === 'unreachable') {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background p-6">
        <div className="flex flex-col items-center gap-4 text-center">
          <Icons.logo className="h-24 w-24 text-primary"/>
          <h1 className="text-lg font-semibold">{t('authGuard.unreachableTitle')}</h1>
          <p className="max-w-sm text-muted-foreground">{t('authGuard.unreachableBody')}</p>
          <button
            type="button"
            className="rounded-md bg-primary px-4 py-2 text-primary-foreground"
            onClick={() => router.refresh()}
          >
            {t('authGuard.retry')}
          </button>
        </div>
      </div>
    );
  }

  if (loading || !user || lock !== "open") {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
           <Icons.logo className="h-32 w-32 animate-pulse text-primary"/>
           <p className="text-muted-foreground">{t('authGuard.securing')}</p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
