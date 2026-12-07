import { and, eq, isNull, sql } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { getActiveSession, needsFirstPassword } from '@/features/auth/server/session';
import { canReviseDonePhases } from '@/features/loja-pronta/editing';
import { getOnboarding } from '@/features/loja-pronta/server/conversation';
import { getStorePhase } from '@/features/loja-pronta/server/store';
import {
  getStudentProducts,
  requireProduct,
  requireProductAction,
} from '@/features/products/server/access';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { db } from '@/server/db';
import {
  session as accountSession,
  storeBrand,
  storeOnboarding,
  stores,
  user,
} from '@/server/db/schema';
import { brandStepPath } from '../steps';
import { getBrand, type Brand } from './brand-store';

export { getBrand, type Brand };

/** Older confirmed brands without an image can still open the logo studio after publication. */
type BrandAccess = 'creating' | 'revising' | 'logo-only';

function brandAccess(
  storePhase: number,
  conversationSent: boolean,
  brand: Pick<Brand, 'completedAt' | 'logoImage'>,
): BrandAccess | null {
  if (conversationSent && storePhase <= 2 && !brand.completedAt) {
    return 'creating';
  }

  if (conversationSent && brand.completedAt && canReviseDonePhases(storePhase)) {
    return 'revising';
  }

  if (conversationSent && brand.completedAt && !brand.logoImage) {
    return 'logo-only';
  }

  return null;
}

/** Páginas da marca: sem poder criar nem rever, levam de volta pra área da Loja Pronta. */
export async function requireBrandStudio(path: string) {
  const student = await requireProduct('loja-pronta', path);
  const userId = student.session.user.id;
  const [onboarding, phase, brand] = await Promise.all([
    getOnboarding(userId),
    getStorePhase(userId),
    getBrand(userId),
  ]);
  const access = brandAccess(phase, Boolean(onboarding.completedAt), brand);
  if (!access) redirect('/loja-pronta');
  if (access === 'logo-only' && path !== brandStepPath('logo')) redirect(brandStepPath('logo'));
  return {
    student,
    answers: onboarding.answers,
    /** O nome escrito na conversa antiga, pra começar o passo do nome com ele. */
    conversationName: onboarding.storeName,
    brand,
    // Só o logo também é rever: escolher volta pro painel, não pros outros passos.
    revising: access !== 'creating',
    logoOnly: access === 'logo-only',
  };
}

/**
 * Mesma regra, pras Server Actions (que podem ser chamadas direto). `logo`: a action é do estúdio
 * do logo (a única que vale no acesso "só o logo").
 */
export async function requireBrandAction({ logo = false }: { logo?: boolean } = {}) {
  const { session, userId } = await requireProductAction('loja-pronta');
  const [onboarding, phase, brand] = await Promise.all([
    getOnboarding(userId),
    getStorePhase(userId),
    getBrand(userId),
  ]);
  const access = brandAccess(phase, Boolean(onboarding.completedAt), brand);
  if (!access) redirect('/loja-pronta');
  if (access === 'logo-only' && !logo) redirect('/loja-pronta');
  return {
    userId,
    sessionId: session.session.id,
    studentName: session.user.name,
    answers: onboarding.answers,
    brand,
    revising: access !== 'creating',
    logoOnly: access === 'logo-only',
  };
}

/** Recheck the exact session and current brand access before sending audio outside the platform. */
export async function canTranscribeBrandSpeech(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const [state] = await db
    .select({
      phase: stores.phase,
      conversationCompletedAt: storeOnboarding.completedAt,
      completedAt: storeBrand.completedAt,
      logoImage: storeBrand.logoImage,
    })
    .from(accountSession)
    .innerJoin(user, eq(user.id, accountSession.userId))
    .innerJoin(storeOnboarding, eq(storeOnboarding.userId, user.id))
    .leftJoin(stores, eq(stores.userId, user.id))
    .leftJoin(storeBrand, eq(storeBrand.userId, user.id))
    .where(
      and(
        eq(accountSession.id, sessionId),
        eq(accountSession.userId, userId),
        isNull(accountSession.impersonatedBy),
        sql`${accountSession.expiresAt} > statement_timestamp() at time zone 'UTC'`,
        sql`${user.banned} is not true`,
        eq(user.mustChangePassword, false),
        effectiveProductAccess(user.id, 'loja-pronta'),
      ),
    );
  return Boolean(
    state && brandAccess(state.phase ?? 1, Boolean(state.conversationCompletedAt), state),
  );
}

/**
 * Imagens do logo (prévia e arquivo): só a dona, com a Loja Pronta, em qualquer fase depois da
 * conversa. Sem acesso: nada (a rota responde 404, sem redirecionar uma imagem).
 */
export async function getOwnBrandForImage() {
  const session = await getActiveSession();
  if (!session || needsFirstPassword(session.user)) return null;
  const userId = session.user.id;
  const [{ products }, onboarding, brand] = await Promise.all([
    getStudentProducts(userId),
    getOnboarding(userId),
    getBrand(userId),
  ]);
  if (!products.includes('loja-pronta') || !onboarding.completedAt) return null;
  return { userId, brand };
}
