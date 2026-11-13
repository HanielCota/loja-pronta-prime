import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { admin } from 'better-auth/plugins';
import { AUTH_COOKIE_PREFIX, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/config/auth';
import { env } from '@/config/env';
import { LEADS_ORIGIN } from '@/config/leads';
import { db } from '@/server/db';
import * as schema from '@/server/db/schema';
import {
  ADMIN_PLUGIN_PATHS,
  AUTH_ADMIN_ROLES,
  authAccessControl,
  authRoles,
} from '@/features/auth/auth-roles';
import { recordVisitStep } from '@/features/staff/server/visit-log';
import { VISIT_SESSION_SECONDS } from '@/features/staff/visit-window';
import { getMentorshipReviewExpiry } from '@/features/sll/server/mentorship-review-access';
import { enqueueEmailVerification } from './account-email-queue';
import { logAuthLibraryError, reportAuthApiError, reportAuthError } from './report-error';
import { verifyAccountPassword } from './verify-password';

const ONE_MINUTE = 60;

/** Return the staff member who opened the visit, or null for a regular session. */
function impersonatorOf(session: object): string | null {
  if (!('impersonatedBy' in session)) return null;
  const { impersonatedBy } = session;
  if (typeof impersonatedBy !== 'string' || impersonatedBy.length === 0) return null;
  return impersonatedBy;
}
const ONE_HOUR = 60 * 60;
const ONE_DAY = 24 * ONE_HOUR;

export const auth = betterAuth({
  appName: 'Escala Shop',
  logger: { level: 'error', log: logAuthLibraryError },
  onAPIError: { onError: reportAuthApiError },
  baseURL: env.BETTER_AUTH_URL,
  // Trust only the two application origins and keep the session cookie host-only.
  trustedOrigins: [env.BETTER_AUTH_URL, LEADS_ORIGIN],
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg', schema }),

  emailAndPassword: {
    enabled: true,
    // Accounts are provisioned through Hotmart or the admin panel.
    disableSignUp: true,
    requireEmailVerification: true,
    password: { verify: verifyAccountPassword },
    minPasswordLength: PASSWORD_MIN_LENGTH,
    maxPasswordLength: PASSWORD_MAX_LENGTH,
  },

  emailVerification: {
    // Reissue verification when the student signs in with an unverified address.
    sendOnSignIn: true,
    sendVerificationEmail: async ({ user, url }) => {
      // Keep Better Auth's password check and replace its address-only confirmation link.
      const callback = new URL(
        new URL(url).searchParams.get('callbackURL') ?? '/',
        env.BETTER_AUTH_URL,
      );
      const version = 'credentialVersion' in user ? user.credentialVersion : null;
      await enqueueEmailVerification(
        user.id,
        user.email,
        typeof version === 'string' ? version : null,
        callback.searchParams.get('next') ?? undefined,
      ).catch((error: unknown) => reportAuthError('verification email enqueue', error));
    },
  },

  user: {
    additionalFields: {
      /**
       * Contas com senha temporária criam a própria senha no primeiro login.
       * `input: false`: ninguém altera isso por requisição; só o servidor.
       */
      mustChangePassword: { type: 'boolean', required: false, defaultValue: true, input: false },
      /**
       * Store the full preferred name for greetings separately from the name on the purchase.
       * Only the server can update it.
       */
      preferredName: { type: 'string', required: false, input: false },
      credentialVersion: { type: 'string', required: false, input: false, returned: false },
    },
  },

  session: {
    expiresIn: 30 * ONE_DAY,
    // Server Components cannot rewrite the session cookie. A fixed lifetime keeps the
    // database and cookie expiry aligned.
    disableSessionRefresh: true,
  },

  // Require the rate-limited Server Actions for sign-in and credential changes.
  // Email links and session reads remain available over HTTP.
  disabledPaths: [
    '/sign-in/email',
    '/sign-up/email',
    '/request-password-reset',
    '/reset-password',
    '/send-verification-email',
    '/verify-email',
    '/change-password',
    // Sign-out must use the Server Action so staff visits return and record their exit.
    '/sign-out',
    // Profile and session mutations must use the application workflows.
    '/update-user',
    '/change-email',
    '/delete-user',
    '/revoke-session',
    '/revoke-sessions',
    '/revoke-other-sessions',
    '/list-sessions',
    '/update-session',
    // Password verification must go through the rate-limited password change workflow.
    '/verify-password',
    // Restrict the admin plugin to server-side callers.
    ...ADMIN_PLUGIN_PATHS,
  ],
  rateLimit: {
    enabled: true,
    window: ONE_MINUTE,
    max: 100,
  },

  advanced: {
    cookiePrefix: AUTH_COOKIE_PREFIX,
    // Read the session and account in one query for pages, presence and video requests.
    database: { joins: true },
  },

  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      const signedIn = ctx.path === '/sign-in/email' ? ctx.context.newSession : null;
      if (!signedIn) return;
      const [current] = await db
        .select({ credentialVersion: schema.user.credentialVersion, banned: schema.user.banned })
        .from(schema.user)
        .where(eq(schema.user.id, signedIn.user.id))
        .for('share');
      const version = 'credentialVersion' in signedIn.user ? signedIn.user.credentialVersion : null;
      // A credential or role change can finish between password verification and session creation.
      if (current && !current.banned && current.credentialVersion === (version ?? null)) {
        return;
      }

      await db.delete(schema.session).where(eq(schema.session.id, signedIn.session.id));
      throw APIError.from('UNAUTHORIZED', {
        code: 'INVALID_EMAIL_OR_PASSWORD',
        message: 'Email ou senha inválidos.',
      });
    }),
  },

  databaseHooks: {
    session: {
      create: {
        before: async (session) => {
          const reviewExpiry = await getMentorshipReviewExpiry(session.userId);
          if (!reviewExpiry) {
            return undefined;
          }

          if (reviewExpiry.getTime() <= Date.now()) {
            throw APIError.from('UNAUTHORIZED', {
              code: 'INVALID_EMAIL_OR_PASSWORD',
              message: 'Email ou senha inválidos.',
            });
          }

          if (reviewExpiry < session.expiresAt) {
            return { data: { ...session, expiresAt: reviewExpiry } };
          }

          return undefined;
        },
        // "Entrar como aluna": a entrada vai pro registro da visita com o nome de quem entrou.
        after: async (session) => {
          const staffId = impersonatorOf(session);
          if (!staffId) return;
          await recordVisitStep({
            kind: 'started',
            sessionId: session.id,
            staffId,
            studentId: session.userId,
            action: 'entrar como aluna',
          });
        },
      },
    },
  },

  // Keep nextCookies last so Server Actions can write the session cookies.
  plugins: [
    admin({
      ac: authAccessControl,
      roles: authRoles,
      adminRoles: AUTH_ADMIN_ROLES,
      impersonationSessionDuration: VISIT_SESSION_SECONDS,
      allowImpersonatingAdmins: false,
    }),
    nextCookies(),
  ],
});
