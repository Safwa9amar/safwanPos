import { randomUUID } from "node:crypto";
import withSerwistInit from "@serwist/next";
import type { NextConfig } from "next";

/**
 * Hosts `next/image` is allowed to fetch from.
 *
 * WHY THIS IS NOT `hostname: "**"` ANY MORE
 * -----------------------------------------
 * `/_next/image` is an unauthenticated endpoint. With a wildcard remote
 * pattern, anyone on the internet can ask OUR server to fetch ANY URL and hand
 * the bytes back. That is two separate problems:
 *
 *  1. SSRF. The fetch originates inside the deployment's network, so it can
 *     reach things the caller cannot — cloud instance metadata
 *     (169.254.169.254), internal admin panels, a database's HTTP console.
 *     Allowing `http` made this strictly worse, since most internal services
 *     are plain HTTP.
 *  2. An open image proxy. Bandwidth and cache storage billed to us, laundering
 *     someone else's traffic through our IP and reputation.
 *
 * WHY THIS IS AN ALLOWLIST OF HOSTS AND NOT SOMETHING TIGHTER
 * ----------------------------------------------------------
 * Product image URLs in this app are free-text user input (`Product.imageUrl`,
 * and the AI product-discovery flow writes scraped URLs into it), so there is
 * no small fixed set of hosts we can derive automatically. The approach taken:
 *
 *  - `http` is dropped entirely. There is no legitimate product image that
 *    needs it, and it is the protocol that reaches internal services.
 *  - Hosts are enumerated below. Add the domains your shop actually pastes
 *    image URLs from; an image from anywhere else simply will not render
 *    through the optimiser.
 *
 * RESIDUAL RISK, STATED PLAINLY: every host listed here is a host we let our
 * server make an outbound request to on an attacker's behalf. That is fine for
 * the CDNs below. Do NOT add a wildcard (`**`, or a bare `*.` on a domain that
 * hosts user content you do not control) without re-reading the two points
 * above. The fully safe end state is to upload product images to our own
 * storage bucket and serve only from there, at which point this list collapses
 * to one entry.
 */
const imageRemotePatterns: NonNullable<
  NonNullable<NextConfig["images"]>["remotePatterns"]
> = [
  // Placeholder / fallback images used by the AI product-discovery flow and
  // src/lib/placeholder-images.json.
  { protocol: "https", hostname: "picsum.photos", pathname: "/**" },
  { protocol: "https", hostname: "images.unsplash.com", pathname: "/**" },
  { protocol: "https", hostname: "placehold.co", pathname: "/**" },

  // Verified against the live database: 7 products currently reference
  // images.pexels.com. Omitting it would have blanked their images.
  { protocol: "https", hostname: "images.pexels.com", pathname: "/**" },

  // Google-hosted images, which is what the product-discovery scraper returns.
  { protocol: "https", hostname: "lh3.googleusercontent.com", pathname: "/**" },
  { protocol: "https", hostname: "encrypted-tbn0.gstatic.com", pathname: "/**" },

  // Blink product photos, store logos and library images: the Blink Supabase
  // project's public storage (`merchant` bucket etc.). Only public objects.
  {
    protocol: "https",
    hostname: "yrgomuepseaktvbsepre.supabase.co",
    pathname: "/storage/v1/object/public/**",
  },

  // Default theme background (src/context/theme-context.tsx).
  {
    protocol: "https",
    hostname: "server.wallpaperalchemy.com",
    pathname: "/**",
  },
];

const nextConfig: NextConfig = {
  /*
   * Type and lint errors fail the build, as they should.
   *
   * These were both `true`, which is how a reference to an undefined variable
   * shipped to production and crashed the receipt screen after a completed
   * sale. The ~80 type errors and every lint error that state was hiding are
   * now fixed, so the gate is on and CI (.github/workflows/ci.yml) keeps it on.
   */
  typescript: {
    ignoreBuildErrors: false,
  },
  eslint: {
    ignoreDuringBuilds: false,
  },

  images: {
    remotePatterns: imageRemotePatterns,
  },

  experimental: {
    serverActions: {
      // Receipt and invoice photos (up to 5 pages) are posted to a Server Action. They are resized to a
      // ~1600px JPEG in the browser first, and `parseImageDataUrl` rejects
      // anything over 3 MB, so this only needs headroom for base64 (+33%).
      bodySizeLimit: "12mb",
    },
  },
};

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  // `next dev` uses Turbopack, which Serwist does not support: test offline with `npm run build && npm start`.
  disable: process.env.NODE_ENV === "development",
  // Static file (no signed-in user in it), fetched when the worker installs.
  additionalPrecacheEntries: [
    { url: "/offline.html", revision: process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID() },
    // Recorded sound effects (src/lib/sounds.ts): precached so the till still beeps without a connection.
    ...["scan", "cash", "success", "error", "delete", "order", "key"].map((n) => ({ url: `/sounds/${n}.mp3`, revision: "1" })),
    // Barcode decoder of the till's camera scan where the browser has none (src/lib/barcode-camera.ts): scans offline too.
    { url: "/vendor/zxing_reader-3.1.9.wasm", revision: "1" },
  ],
});

export default withSerwist(nextConfig);
