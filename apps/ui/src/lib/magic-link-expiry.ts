/**
 * How long a magic link lasts, in minutes. The API decides it
 * (`MAGIC_LINK_EXPIRES_IN` in `apps/api/server/utils/auth-config.ts`). A test
 * keeps the two in step.
 */
export const MAGIC_LINK_EXPIRY_MINUTES = 15;
