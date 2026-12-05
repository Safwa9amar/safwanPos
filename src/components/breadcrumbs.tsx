
"use client";

import React from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Home } from 'lucide-react';
import { shortId } from '@/lib/short-id';
import { useLiveQuery } from 'dexie-react-hooks';
import { useSync } from '@/context/sync-context';
import { namedRecordOfPath } from '@/lib/offline/route-id';

/** A Prisma cuid, e.g. `cmu72t5490004kln1ligealu6`: shown shortened, not title-cased. */
const isRecordId = (s: string) => /^c[a-z0-9]{20,}$/.test(s);

export function Breadcrumbs() {
  const pathname = usePathname();
  const segments = pathname.split('/').filter(Boolean);
  // A supplier / customer page shows the record's name (from this PC's copy), not its id.
  const { db } = useSync();
  const named = namedRecordOfPath(pathname);
  const recordName = useLiveQuery(
    async () => (db && named ? ((await db[named.table].get(named.id))?.name ?? null) : null),
    [db, named?.table, named?.id]
  );

  const capitalize = (s: string) => {
    if (isRecordId(s)) return `#${shortId(s)}`;
    // Handle special cases
    if (s.toLowerCase() === 'pos') return 'POS';
    if (s.toLowerCase() === 'ai-history') return 'AI History';
    
    return s
      .split('-')
      .map(word => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  return (
    <nav aria-label="Breadcrumb" className="min-w-0 text-sm font-medium">
      <ol className="flex min-w-0 items-center gap-1.5">
        <li>
          <Link href="/home" className="text-muted-foreground hover:text-foreground">
            <Home className="h-4 w-4" />
            <span className="sr-only">Home</span>
          </Link>
        </li>
        {segments.map((segment, index) => {
          const href = '/' + segments.slice(0, index + 1).join('/');
          const isLast = index === segments.length - 1;

          return (
            <React.Fragment key={href}>
              {/* On a phone only the last two levels fit; earlier ones hide. */}
              <li className={cn(
                "flex min-w-0 items-center gap-1.5",
                index < segments.length - 2 && "hidden sm:flex"
              )}>
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground rtl:rotate-180" />
                <Link
                  href={href}
                  className={cn(
                    "truncate hover:text-foreground",
                    isLast ? "text-foreground pointer-events-none" : "text-muted-foreground"
                  )}
                  aria-current={isLast ? "page" : undefined}
                >
                  {named && index === 1 && recordName ? recordName : capitalize(segment)}
                </Link>
              </li>
            </React.Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
