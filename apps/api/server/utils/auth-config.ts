import type { SendEmailUnifiedProps } from "@beztack/email";
import { type BetterAuthOptions, type BetterAuthPlugin, betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import {
  admin,
  haveIBeenPwned,
  magicLink,
  multiSession,
  openAPI,
  organization,
  twoFactor,
} from "better-auth/plugins";
import { adminAc, userAc } from "better-auth/plugins/admin/access";
import {
  isAllowlistedAppAdminEmail,
  isAppAdminActor,
} from "../domain/organization-access/implementation";
import type { Files } from "../domain/files";
import { resolveAllowedOrigins } from "./cors-origins";

/**
 * Routes of the Polar plugin that Beztack does not offer. Subscriptions are
 * listed by `/api/subscriptions`, behind the billing gate, and usage is the
 * server's to report. The plugin has no option to leave them out.
 */
const DISABLED_AUTH_PATHS = ["/customer/subscriptions/list", "/usage/ingest"];

/**
 * Everything the better-auth config needs from the outside world. `auth.ts`
 * wires the real database, env and email sender; tests pass `memoryAdapter`
 * and a fake sender, so they exercise this exact config.
 */
export type AuthConfigDeps = {
  database: BetterAuthOptions["database"];
  appName: string;
  /** Public UI URL: invitation links, trusted origin and cookie `secure`. */
  appUrl: string;
  /** Extra trusted origins, comma-separated (`CORS_ORIGINS`). */
  corsOrigins: string;
  /** Normalized `APP_ADMIN_EMAILS` allowlist. */
  appAdminEmails: string[];
  sendEmail: (props: SendEmailUnifiedProps) => Promise<unknown>;
  /** Provider plugins (e.g. Polar), appended after the core ones. */
  plugins?: BetterAuthPlugin[];
  /**
   * Give every new user a Personal organization (they own it) at sign-up.
   * Off by default so a caller that does not opt in creates nothing. `auth.ts`
   * turns it on only when `SUBSCRIPTION_MODE=organization`.
   */
  personalOrganizationOnSignup?: boolean;
  /**
   * Files' work before an organization or a user is deleted (ADR 0008): the
   * registry has no cascading foreign key, so these hooks trash the owner's
   * Files. Default: none, and every deletion is refused, so no File is ever
   * left behind by a deleted owner.
   */
  files?: Pick<Files, "organizationDeleted" | "userDeleted">;
};

const noFiles: Pick<Files, "organizationDeleted" | "userDeleted"> = {
  organizationDeleted: () => Promise.reject(new Error("Files: no Files module configured")),
  userDeleted: () => Promise.reject(new Error("Files: no Files module configured")),
};

/** The slice of the finished instance that the database hooks call. */
type AuthInstanceSlice = {
  api: {
    createOrganization(input: {
      body: { name: string; slug: string; userId: string };
    }): Promise<{ id: string } | null>;
  };
  $context: Promise<{
    logger: { error(message: string, ...args: unknown[]): void };
    adapter: {
      findMany<T>(input: {
        model: string;
        where: { field: string; value: string }[];
        sortBy: { field: string; direction: "asc" | "desc" };
        limit: number;
      }): Promise<T[]>;
      updateMany(input: {
        model: string;
        where: { field: string; value: string }[];
        update: Record<string, unknown>;
      }): Promise<number>;
    };
  }>;
};

type SessionUserLike = { id: string; email?: string | null; role?: unknown };

function getSessionUser(session: unknown): SessionUserLike | null {
  if (!session || typeof session !== "object") {
    return null;
  }
  return (session as { user?: SessionUserLike }).user ?? null;
}

const PERSONAL_ORGANIZATION_CREATE_ATTEMPTS = 3;

/**
 * Display name of a Personal organization; `{name}` is the user's name.
 *
 * English on purpose and free of env: the API does not know the visitor's
 * language at sign-up, and the name is stored, so it cannot follow a later
 * language switch. A project that serves another language changes this one
 * constant (for example `"Organización de {name}"`).
 */
export const PERSONAL_ORGANIZATION_NAME_TEMPLATE = "{name}'s organization";

/** Name used for `{name}` when the user has none. */
const PERSONAL_ORGANIZATION_FALLBACK_NAME = "Personal";

/**
 * Whether sign-up creates a Personal organization: only in organization mode
 * (users are billed directly in user mode, so an organization would be noise)
 * and only when `PERSONAL_ORGANIZATION_ON_SIGNUP` is on.
 */
export function shouldCreatePersonalOrganization(options: {
  subscriptionMode: "user" | "organization";
  onSignup: boolean;
}): boolean {
  return options.subscriptionMode === "organization" && options.onSignup;
}

export function personalOrganizationName(userName: string): string {
  return PERSONAL_ORGANIZATION_NAME_TEMPLATE.replace(
    "{name}",
    userName.trim() || PERSONAL_ORGANIZATION_FALLBACK_NAME,
  );
}

/** Lowercase ASCII words joined by `-`; empty when nothing usable is left. */
function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function randomSuffix(): string {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 8);
}

/** `https://app.example.com/` -> `https://app.example.com` (no trailing slash). */
function getAppBaseUrl(appUrl: string): string {
  return appUrl.replace(/\/+$/, "");
}

/** Magic link lifetime, in seconds. */
const MAGIC_LINK_EXPIRES_IN = 15 * 60;

/**
 * At most this many magic links per email within one link lifetime. The rest
 * answer 429 whether or not the account exists, so the limit reveals nothing.
 */
export const MAGIC_LINK_REQUESTS_PER_EMAIL = 3;

/**
 * Prefix of the `verification` rows that count magic link requests: one row
 * per request, expiring when it leaves the window. Kept in the database, not
 * in memory, so every serverless instance sees the same count.
 */
const MAGIC_LINK_REQUEST_IDENTIFIER = "magic-link-request:";

/**
 * Error a refused magic link redirects with when the user has two-factor
 * enabled: better-auth 1.7.19 asks for the second factor only after the
 * password sign-ins, so the user signs in with their password instead.
 */
export const MAGIC_LINK_TWO_FACTOR_ERROR = "TWO_FACTOR_REQUIRED";

type MiddlewareContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];

/** Where `/magic-link/verify` sends errors, as better-auth itself builds it. */
function magicLinkErrorUrl(
  query: Record<string, unknown> | undefined,
  baseURL: string,
  error: string,
): string {
  const callbackURL = new URL(stringOr(query?.callbackURL, "/"), baseURL).toString();
  const errorURL = new URL(stringOr(query?.errorCallbackURL, callbackURL), baseURL);
  errorURL.searchParams.set("error", error);
  return errorURL.toString();
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === "string" && value ? value : fallback;
}

/**
 * Without email credentials (`nitro dev` only) no magic link can arrive, so the
 * request fails naming them, for any address. Other failures stay silent.
 */
function refuseWithoutEmail(result: unknown): void {
  const { notConfigured, error } = (result ?? {}) as { notConfigured?: true; error?: string };
  if (notConfigured) {
    throw new APIError("SERVICE_UNAVAILABLE", { code: "EMAIL_NOT_CONFIGURED", message: error });
  }
}

/** Only production omits Better Auth's OpenAPI schema and reference routes. */
export function shouldExposeAuthReference(nodeEnv: string | undefined): boolean {
  return nodeEnv !== "production";
}

export function createAuth(deps: AuthConfigDeps) {
  const appBaseUrl = getAppBaseUrl(deps.appUrl);
  const files = deps.files ?? noFiles;

  // The database hooks below run inside `betterAuth()`, so they reach the
  // finished instance through this reference, which is set before any request.
  let instance: AuthInstanceSlice | undefined;

  async function activateOrganization(userId: string, organizationId: string): Promise<void> {
    const current = instance;
    if (!current) {
      return;
    }
    const { adapter } = await current.$context;
    await adapter.updateMany({
      model: "session",
      where: [{ field: "userId", value: userId }],
      update: { activeOrganizationId: organizationId },
    });
  }

  async function createPersonalOrganization(user: { id: string; name: string }): Promise<void> {
    const current = instance;
    if (!current) {
      return;
    }
    const baseName = user.name.trim() || PERSONAL_ORGANIZATION_FALLBACK_NAME;
    const baseSlug = slugify(baseName) || "personal";
    let lastError: unknown;
    for (let attempt = 0; attempt < PERSONAL_ORGANIZATION_CREATE_ATTEMPTS; attempt += 1) {
      try {
        const organization = await current.api.createOrganization({
          body: {
            name: personalOrganizationName(user.name),
            slug: `${baseSlug}-${randomSuffix()}`,
            userId: user.id,
          },
        });
        // better-auth runs this hook after the sign-up session already
        // exists, so that session needs the new Organization activated.
        if (organization?.id) {
          await activateOrganization(user.id, organization.id);
        }
        return;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  }

  /** Goes through the better-auth logger, like the rest of the auth hooks. */
  async function logPersonalOrganizationFailure(error: unknown): Promise<void> {
    const current = instance;
    if (!current) {
      return;
    }
    const { logger } = await current.$context;
    logger.error("Could not create the Personal organization", error);
  }

  async function findOldestOrganizationId(userId: string): Promise<string | null> {
    const current = instance;
    if (!current) {
      return null;
    }
    const { adapter } = await current.$context;
    const [oldest] = await adapter.findMany<{ organizationId: string }>({
      model: "member",
      where: [{ field: "userId", value: userId }],
      sortBy: { field: "createdAt", direction: "asc" },
      limit: 1,
    });
    return oldest?.organizationId ?? null;
  }

  /**
   * Counts this request against its email, or answers 429 without counting
   * when the email already used its `MAGIC_LINK_REQUESTS_PER_EMAIL`.
   */
  async function limitMagicLinkRequests(ctx: MiddlewareContext): Promise<void> {
    const email = (ctx.body as { email?: unknown } | undefined)?.email;
    if (typeof email !== "string") {
      // The endpoint rejects the body itself.
      return;
    }
    const identifier = `${MAGIC_LINK_REQUEST_IDENTIFIER}${email.trim().toLowerCase()}`;
    const now = new Date();
    const { adapter, internalAdapter } = ctx.context;
    await adapter.deleteMany({
      model: "verification",
      where: [
        { field: "identifier", value: identifier },
        { field: "expiresAt", value: now, operator: "lte" },
      ],
    });
    const recent = await adapter.findMany<{ id: string }>({
      model: "verification",
      where: [
        { field: "identifier", value: identifier },
        { field: "expiresAt", value: now, operator: "gt" },
      ],
    });
    if (recent.length >= MAGIC_LINK_REQUESTS_PER_EMAIL) {
      throw new APIError("TOO_MANY_REQUESTS", {
        code: "TOO_MANY_MAGIC_LINK_REQUESTS",
        message: "Too many magic links requested for this email. Try again later.",
      });
    }
    await internalAdapter.createVerificationValue({
      identifier,
      value: "1",
      expiresAt: new Date(now.getTime() + MAGIC_LINK_EXPIRES_IN * 1000),
    });
  }

  const auth = betterAuth({
    database: deps.database,
    disabledPaths: DISABLED_AUTH_PATHS,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
    },
    socialProviders: {},
    trustedOrigins: resolveAllowedOrigins({
      corsOrigins: deps.corsOrigins,
      appUrl: deps.appUrl,
    }),
    plugins: [
      haveIBeenPwned(),
      magicLink({
        expiresIn: MAGIC_LINK_EXPIRES_IN,
        // The `verification` row keeps a SHA-256 of the token, so a database
        // leak does not hand out working links.
        storeToken: "hashed",
        async sendMagicLink({ email, url }) {
          const result = await deps.sendEmail({
            type: "magic-link",
            to: email,
            data: { loginUrl: url },
          });
          refuseWithoutEmail(result);
        },
      }),
      twoFactor({ issuer: deps.appName }),
      multiSession({ maximumSessions: 5 }),
      // `sudo` is the App admin role. better-auth only accepts admin roles it
      // knows, so `sudo` is registered with the admin access controls. The
      // allowlist half of App admin is enforced in `hooks.before` below.
      admin({
        defaultRole: "user",
        adminRoles: ["sudo"],
        roles: { sudo: adminAc, user: userAc },
      }),
      organization({
        requireEmailVerificationOnInvitation: false,
        async sendInvitationEmail(data) {
          await deps.sendEmail({
            type: "organization-invitation",
            to: data.email,
            data: {
              invitedByUsername: data.inviter.user.name,
              invitedByEmail: data.inviter.user.email,
              organizationName: data.organization.name,
              invitationUrl: `${appBaseUrl}/accept-invitation/${data.id}`,
            },
          });
        },
        organizationDeletion: {
          disabled: false,
        },
        organizationHooks: {
          // A failure here refuses the deletion: an organization row is never
          // gone while its Files are still served.
          beforeDeleteOrganization: async ({ organization }) => {
            await files.organizationDeleted(organization.id);
          },
        },
        teams: {
          enabled: true,
          maximumTeams: 50,
          allowRemovingAllTeams: false,
        },
      }),
      ...(shouldExposeAuthReference(process.env.NODE_ENV) ? [openAPI()] : []),
      ...(deps.plugins ?? []),
    ],
    databaseHooks: {
      user: {
        create: {
          // Best effort: a failure here must not undo the sign-up. A user
          // without an Organization is told to create one when they pay.
          after: async (user, context) => {
            // A magic link to an unknown email creates the user, which
            // `/sign-up*` in `hooks.after` never sees. Best effort as well:
            // a failure here must not leave the new user without a session.
            if (context?.path === "/magic-link/verify") {
              try {
                await deps.sendEmail({
                  type: "welcome",
                  to: user.email,
                  data: { username: user.name },
                });
              } catch (error) {
                context.context.logger.error("Could not send the welcome email", error);
              }
            }
            if (!deps.personalOrganizationOnSignup) {
              return;
            }
            try {
              await createPersonalOrganization(user);
            } catch (error) {
              await logPersonalOrganizationFailure(error);
            }
          },
        },
        delete: {
          // Trash the user's own Files and replace them as Uploader with a
          // pseudonym per organization. A failure refuses the deletion.
          before: async (user) => {
            await files.userDeleted(user.id);
          },
        },
      },
      session: {
        create: {
          // Every new session starts in the user's oldest Organization.
          before: async (session, context) => {
            // A magic link would skip the second factor (see
            // `MAGIC_LINK_TWO_FACTOR_ERROR`): refuse it before the session
            // row or its cookie exist.
            if (context?.path === "/magic-link/verify") {
              const user = await context.context.internalAdapter.findUserById(session.userId);
              if ((user as { twoFactorEnabled?: unknown } | null)?.twoFactorEnabled === true) {
                throw context.redirect(
                  magicLinkErrorUrl(
                    context.query,
                    context.context.baseURL,
                    MAGIC_LINK_TWO_FACTOR_ERROR,
                  ),
                );
              }
            }
            if (session.activeOrganizationId) {
              return;
            }
            const activeOrganizationId = await findOldestOrganizationId(session.userId);
            if (!activeOrganizationId) {
              return;
            }
            return { data: { ...session, activeOrganizationId } };
          },
        },
      },
    },
    hooks: {
      // Every better-auth `/admin/*` endpoint requires an App admin: `sudo`
      // alone (without an allowlisted email) is refused here.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path === "/sign-in/magic-link") {
          await limitMagicLinkRequests(ctx);
          return;
        }
        if (!ctx.path.startsWith("/admin/")) {
          return;
        }
        const session = await getSessionFromCtx(ctx);
        if (!session) {
          // Let the endpoint answer 401 itself.
          return;
        }
        if (!isAppAdminActor(session.user, deps.appAdminEmails)) {
          throw new APIError("FORBIDDEN", { message: "App admin access required" });
        }
      }),
      after: createAuthMiddleware(async (ctx) => {
        const newSession = ctx.context.newSession;

        if (ctx.path.startsWith("/sign-up") && newSession) {
          await deps.sendEmail({
            type: "welcome",
            to: newSession.user.email,
            data: { username: newSession.user.name },
          });
        }

        // Promote an allowlisted operator to `sudo` when they sign up or in.
        const sessionUser = getSessionUser(newSession);
        if (
          sessionUser &&
          isAllowlistedAppAdminEmail(sessionUser.email, deps.appAdminEmails) &&
          !isAppAdminActor(sessionUser, deps.appAdminEmails)
        ) {
          await ctx.context.internalAdapter.updateUser(sessionUser.id, { role: "sudo" });
        }
      }),
    },
    advanced: {
      // better-auth keys this map by the cookie's own name (`session_token`).
      // The old `sessionToken` key matched nothing, so none of its attributes
      // ever applied; the live cookie has been better-auth's default
      // (`SameSite=Lax`), which the UI's same-origin proxy relies on. Only
      // `secure` is set here, so that behaviour is kept.
      cookies: {
        session_token: {
          attributes: {
            // Secure whenever the app is served over HTTPS, local or not.
            secure: new URL(deps.appUrl).protocol === "https:",
            httpOnly: true,
          },
        },
      },
    },
  });

  instance = auth as unknown as AuthInstanceSlice;
  return auth;
}
