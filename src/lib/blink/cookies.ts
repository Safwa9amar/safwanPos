/** Cookie names + options shared by the middleware, route handlers and actions. */

export const POS_AT_COOKIE = "pos_at";
export const POS_RT_COOKIE = "pos_rt";
/** Set while the till is locked (PIN screen). Not a credential. */
export const POS_LOCK_COOKIE = "pos_lock";

/**
 * The unlocked staff member's stored permission overrides, cached by the middleware so it does not call `/pos/me` on every
 * page (the session token only carries the role). UX only, never a credential: blink-server enforces every permission.
 */
export const POS_PERM_COOKIE = "pos_perm";
export const PERM_TTL_S = 120;

/**
 * Set by `/auth/handoff`, which only the Blink mobile app opens: this browser is the POS screen inside the app
 * (`useInBlinkApp`). Readable by the page, not a credential.
 */
export const POS_EMBED_COOKIE = "pos_embed";
export const EMBED_MAX_AGE = 60 * 60 * 24 * 365; // 1 y

/** Short-lived bearer of the merchant sign-up (`/pos/auth/onboarding*`). */
export const POS_ONBOARD_COOKIE = "pos_onboard";

export const ONBOARD_MAX_AGE = 60 * 60; // 60 min
export const AT_MAX_AGE = 60 * 60 * 12; // 12 h
export const RT_MAX_AGE = 60 * 60 * 24 * 30; // 30 d

const secure = process.env.NODE_ENV === "production";

export const atCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: AT_MAX_AGE,
};

export const rtCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: RT_MAX_AGE,
};

export const lockCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: RT_MAX_AGE,
};

export const embedCookieOptions = {
  httpOnly: false,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: EMBED_MAX_AGE,
};

export const onboardCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: ONBOARD_MAX_AGE,
};

export const permCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: 60 * 60,
};
