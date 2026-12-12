import { betterAuth, getCurrentAdapter, type DBAdapter } from 'better-auth';
import { runWithAdapter } from '@better-auth/core/context';
import { AsyncLocalStorage } from 'node:async_hooks';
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
import { VISIT_SESSION_SECONDS } from '@/features/staff/visit-window';
import { getMentorshipReviewExpiry } from '@/features/sll/server/mentorship-review-access';
import { enqueueEmailVerification } from './account-email-queue';
import { logAuthLibraryError, reportAuthApiError, reportAuthError } from './report-error';
import { verifyAccountPassword } from './verify-password';

const ONE_HOUR = 60 * 60;
const ONE_DAY = 24 * ONE_HOUR;
const IMPERSONATE_PATH = '/admin/impersonate-user';
const STOP_IMPERSONATING_PATH = '/admin/stop-impersonating';
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
const visitContext = new AsyncLocalStorage<{ adapter: DBAdapter; tx: Transaction }>();

// As ações da visita gravam os cookies só depois das próprias conferências de banco e de acesso:
// nessas duas rotas o `nextCookies` não grava nada sozinho.
const cookiePlugin = nextCookies();
const serverCookies = {
  ...cookiePlugin,
  hooks: {
    ...cookiePlugin.hooks,
    after: cookiePlugin.hooks.after.map((hook) => ({
      ...hook,
      matcher: (ctx: Parameters<typeof hook.matcher>[0]) =>
        ctx.path !== IMPERSONATE_PATH && ctx.path !== STOP_IMPERSONATING_PATH && hook.matcher(ctx),
    })),
  },
};

/**
 * Cria a sessão da visita e os cookies assinados pelo mesmo adaptador da transação de quem chama,
 * pra que a sessão, a conferência de acesso e o registro sejam gravados (ou desfeitos) juntos.
 */
export function createStaffVisitSession(tx: Transaction, studentId: string, headers: Headers) {
  const adapter = drizzleAdapter(tx, { provider: 'pg', schema })(auth.options);
  return visitContext.run({ adapter, tx }, () =>
    runWithAdapter(adapter, () =>
      auth.api.impersonateUser({ body: { userId: studentId }, headers, returnHeaders: true }),
    ),
  );
}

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

  // Login e troca de credenciais só pelas Server Actions com limite de tentativas. A rota do App
  // Router já só expõe a sessão e a saúde; desligar aqui também protege se ela mudar.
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
  // O limite fica na rota do App Router: contador no banco (vale entre réplicas) e IP pelos proxies
  // confiáveis. O da biblioteca guardaria a contagem na memória de cada réplica.
  rateLimit: { enabled: false },

  advanced: {
    cookiePrefix: AUTH_COOKIE_PREFIX,
    // Read the session and account in one query for pages, presence and video requests.
    database: { joins: true },
  },

  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path === IMPERSONATE_PATH) {
        // Visita só pelo `createStaffVisitSession`: uma chamada direta à rota fica sem registro.
        const adapter = visitContext.getStore()?.adapter;
        if (!adapter || (await getCurrentAdapter(ctx.context.adapter)) !== adapter) {
          throw APIError.fromStatus('FORBIDDEN');
        }
      }
    }),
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
          // A visita já ocupa uma conexão. Pedir outra aqui esgota o pool nas entradas simultâneas.
          const reviewExpiry = await getMentorshipReviewExpiry(
            session.userId,
            visitContext.getStore()?.tx,
          );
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
    serverCookies,
  ],
});
