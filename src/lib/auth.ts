/**
 * Compatibility adapter. The email/JWT auth that lived here is gone: the
 * session is now the Blink POS token (see `src/lib/blink/session.ts`, which
 * documents the old → new mapping). Every export below keeps its old name and
 * call shape so un-ported domain files compile while they are migrated.
 *
 * New code: import from `@/lib/blink/session` directly.
 */
export {
  AuthError,
  getSession,
  requireActiveSubscription,
  requireRole,
  requireSession,
  requireTenantId,
} from "@/lib/blink/session";
export type { SessionUser } from "@/lib/blink/session";
