"use client";

import { useEffect } from 'react';
import { useAuth } from '@/context/auth-context';
import { getProducts } from '@/app/inventory/actions';
import { differenceInDays } from 'date-fns';

const NOTIFICATION_PERMISSION_KEY = 'notification-permission';
const LAST_NOTIFICATION_DATE_KEY = 'last-notification-date';

/** True when the browser exposes the Notification API at all. */
function notificationsSupported(): boolean {
  // `Notification` is undefined in non-secure contexts, in some in-app
  // browsers, and on iOS Safari outside an installed PWA. The old code read
  // `Notification.permission` unguarded, which throws a ReferenceError there
  // and takes the surrounding effect down with it.
  return typeof window !== 'undefined' && typeof Notification !== 'undefined';
}

/**
 * Asks the browser for notification permission.
 *
 * MUST be called from a user gesture (a click on a "Enable expiry alerts"
 * control). Chrome ignores — and Firefox outright rejects — a permission
 * prompt that is not tied to one, and an unprompted prompt on page load is the
 * single most disliked pattern on the web.
 *
 * FOLLOW-UP: nothing calls this yet. The natural home is a toggle in Settings
 * (`src/app/settings/**`), which is owned by another slice, so this component
 * only stops the unprompted request and exports the hook for that UI to use.
 * Until then, users who have already granted permission keep getting alerts
 * and everyone else gets none.
 */
export async function requestExpirationNotificationPermission(): Promise<
  NotificationPermission | 'unsupported'
> {
  if (!notificationsSupported()) return 'unsupported';

  const permission = await Notification.requestPermission();
  try {
    localStorage.setItem(NOTIFICATION_PERMISSION_KEY, permission);
  } catch {
    // Private mode / blocked storage. Not worth failing the request over.
  }
  return permission;
}

export function ProductExpirationNotifier() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    if (!notificationsSupported()) return;

    const notifyIfExpiring = async () => {
      // Read-only. We never prompt from here — see
      // `requestExpirationNotificationPermission` above.
      if (Notification.permission !== 'granted') return;

      const lastNotificationDate = localStorage.getItem(LAST_NOTIFICATION_DATE_KEY);
      const today = new Date().toDateString();

      // Once per day per browser. This also keeps the product-table fetch below
      // from running on every tick of the interval.
      if (lastNotificationDate === today) return;

      // NOTE: this pulls the whole product table. It is gated to once per day
      // per browser, but it is still an unnecessary full-table read per device
      // — a dedicated "expiring soon" server action with a `where` clause on
      // `expiryDate` would be the right shape. `src/app/inventory/**` is owned
      // by another slice, so it is left as a follow-up.
      const { products, error } = await getProducts();
      if (error || !products) return;

      const expiringProducts = products.filter(product => {
        if (!product.expiryDate) return false;
        const expiry = new Date(product.expiryDate);
        const daysLeft = differenceInDays(expiry, new Date());
        return daysLeft >= 0 && daysLeft <= 30;
      });

      if (expiringProducts.length === 0) return;

      const notificationTitle = `⚠️ ${expiringProducts.length} Product(s) Expiring Soon`;
      const notificationBody = expiringProducts
          .map(p => `${p.name} (expiring in ${differenceInDays(new Date(p.expiryDate!), new Date())} days)`)
          .join('\n');

      new Notification(notificationTitle, {
        body: notificationBody,
        icon: '/logo.svg',
      });

      localStorage.setItem(LAST_NOTIFICATION_DATE_KEY, today);
    };

    void notifyIfExpiring();
    const interval = setInterval(() => {
      void notifyIfExpiring();
    }, 1000 * 60 * 60 * 4); // Check every 4 hours

    return () => clearInterval(interval);

  }, [user]);

  return null; // This component does not render anything
}
