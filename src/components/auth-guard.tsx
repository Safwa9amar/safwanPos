"use client";


import React from 'react';
import { useAuth } from '@/context/auth-context';
import { usePathname, useRouter } from 'next/navigation';
import { Icons } from '@/components/icons';
import { useTranslation } from '@/hooks/use-translation';
import { isLocallyLocked } from '@/lib/offline/local-lock';

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation();
  // Read after mount: the flag lives in localStorage, which the server render does not have.
  const [locked, setLocked] = React.useState(false);

  React.useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  React.useEffect(() => {
    const now = isLocallyLocked() && pathname !== '/lock';
    setLocked(now);
    if (now) router.replace('/lock');
  }, [pathname, router]);

  if (loading || !user || locked) {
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
