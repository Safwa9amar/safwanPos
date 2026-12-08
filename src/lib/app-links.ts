/**
 * Where customers get the Blink mobile app. A store whose link is empty shows
 * as "coming soon" in the sidebar.
 */
export const APP_LINKS = {
  googlePlay: "https://play.google.com/store/apps/details?id=com.astro0666.blink",
  // Set once the App Store listing exists: https://apps.apple.com/app/id<number>
  appStore: "",
} as const;
