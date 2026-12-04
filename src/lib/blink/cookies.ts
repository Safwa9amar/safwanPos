/** Cookie names + options shared by the middleware, route handlers and actions. */

export const POS_AT_COOKIE = "pos_at";
export const POS_RT_COOKIE = "pos_rt";
/** Set while the till is locked (PIN screen). Not a credential. */
export const POS_LOCK_COOKIE = "pos_lock";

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

export const onboardCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure,
  path: "/",
  maxAge: ONBOARD_MAX_AGE,
};
