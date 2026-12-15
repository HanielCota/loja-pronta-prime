import { and, asc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { asRecord } from '@/lib/as-record';
import { SHOPEE_STORE } from '@/config/onboarding';
import { cleanAnswers, legacyStoreName } from '@/features/loja-pronta/answers';
import { effectiveProductAccess } from '@/features/products/server/eligibility';
import { db } from '@/server/db';
import { logoStudio, storeBrand, storeOnboarding, stores, user } from '@/server/db/schema';
import { automaticBrandDescription, automaticBrandName } from '../automatic';
import { MAX_GENERATIONS } from '../logo-studio/model';
import { createStudioLogo } from '../logo-studio/server/generate';
import { getLogoStudio } from '../logo-studio/server/studio-store';
import { brandFingerprint } from './fingerprint';

/**
 * A marca sai pronta sozinha: ela não escolhe nem confirma nada. Ao enviar a conversa, o nome e o
 * texto saem das respostas (sem IA) e a marca já fica confirmada; a loja segue pra Shopee. O logo
 * (IA, de 15 s a 2 min) é feito depois pelo worker, sem ela esperar numa tela: quando fica
 * pronto, entra na marca e a publicação automática da Shopee passa a enviar tudo.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** A fase depois da marca: abrir a conta na Shopee, ou conectar quem já tem loja lá. */
function phaseAfterBrand(answers: Record<string, unknown>): 3 | 4 {
  return answers.vendas === SHOPEE_STORE ? 4 : 3;
}

/**
 * Completa o que falta na marca (o que já estava salvo fica), confirma e avança a loja pra fase da
 * Shopee. Roda dentro da transação que envia a conversa (e no worker, pras alunas que já tinham
 * enviado a conversa antes da marca automática).
 */
export async function confirmAutomaticBrand(
  tx: Transaction,
  userId: string,
  answers: Record<string, unknown>,
  studentName: string,
) {
  const clean = cleanAnswers(answers);
  const [current] = await tx
    .select({
      name: storeBrand.name,
      description: storeBrand.description,
      logoImage: storeBrand.logoImage,
      completedAt: storeBrand.completedAt,
    })
    .from(storeBrand)
    .where(eq(storeBrand.userId, userId))
    .for('update');
  const name = current?.name ?? automaticBrandName(clean, studentName, legacyStoreName(answers));
  const description = current?.description ?? automaticBrandDescription(clean, name);
  const logoImage = current?.logoImage ?? null;
  const brand = {
    name,
    description,
    completedAt: current?.completedAt ?? new Date(),
    publicationFingerprint: brandFingerprint({ name, description, logoImage }),
  };
  await tx
    .insert(storeBrand)
    .values({ userId, ...brand })
    .onConflictDoUpdate({ target: storeBrand.userId, set: brand });
  const next = phaseAfterBrand(clean);
  // Só avança quem ainda está na conversa ou na marca (nunca volta uma loja que já passou).
  await tx
    .insert(stores)
    .values({ userId, phase: next })
    .onConflictDoUpdate({
      target: stores.userId,
      set: { phase: next },
      setWhere: lte(stores.phase, 2),
    });
}

/** Alunas com a conversa enviada, a Loja Pronta liberada e a conta ativa. */
function activeStudent() {
  return and(
    sql`${storeOnboarding.completedAt} is not null`,
    sql`${user.banned} is not true`,
    effectiveProductAccess(user.id, 'loja-pronta'),
  );
}

const BATCH = 20;

/** Marcas da fase antiga (ela escolhia tudo) que ficaram pela metade: completa e confirma. */
async function confirmPendingBrands(shouldContinue: () => boolean) {
  const pending = await db
    .select({ userId: user.id, name: user.name, answers: storeOnboarding.answers })
    .from(storeOnboarding)
    .innerJoin(user, eq(user.id, storeOnboarding.userId))
    .leftJoin(stores, eq(stores.userId, user.id))
    .leftJoin(storeBrand, eq(storeBrand.userId, user.id))
    .where(
      and(
        activeStudent(),
        or(isNull(stores.phase), lte(stores.phase, 2)),
        isNull(storeBrand.completedAt),
      ),
    )
    .orderBy(asc(user.id))
    .limit(BATCH);
  for (const student of pending) {
    if (!shouldContinue()) return;
    await db.transaction(async (tx) => {
      // Acesso revogado ou conta bloqueada depois da leitura do lote: não confirma a marca.
      const [still] = await tx
        .select({ id: user.id })
        .from(user)
        .innerJoin(storeOnboarding, eq(storeOnboarding.userId, user.id))
        .where(and(eq(user.id, student.userId), activeStudent()))
        .for('share', { of: user });
      if (!still) return;
      await confirmAutomaticBrand(tx, student.userId, asRecord(student.answers), student.name);
    });
  }
}

/** Uma falha espera um pouco antes de tentar de novo (a IA fora do ar não vira um laço). */
const RETRY_AFTER_MS = 5 * 60_000;
// A geração pode levar dois minutos. Se o processo cair, outro recupera a marca após o prazo.
const CLAIM_MS = 10 * 60_000;

/**
 * Põe o logo na marca, sem trocar um logo que já esteja lá, e confirma de novo (a marca com o
 * logo é a que vai pra Shopee).
 */
async function setBrandLogo(userId: string, key: string, claim: Date) {
  await db.transaction(async (tx) => {
    const [brand] = await tx
      .select({ name: storeBrand.name, description: storeBrand.description })
      .from(storeBrand)
      .where(
        and(
          eq(storeBrand.userId, userId),
          isNull(storeBrand.logoImage),
          eq(storeBrand.logoNextAttemptAt, claim),
        ),
      )
      .for('update');
    if (!brand) return;
    await tx
      .update(storeBrand)
      .set({
        logoImage: key,
        logoNextAttemptAt: null,
        logoRetryScheduled: false,
        publicationFingerprint: brandFingerprint({ ...brand, logoImage: key }),
      })
      .where(eq(storeBrand.userId, userId));
  });
}

/**
 * Faz o logo de uma marca confirmada que ainda não tem. Um logo que ela já tinha criado antes (e
 * não escolheu) vale: entra sem gastar outra criação.
 */
async function createBrandLogo(
  userId: string,
  storeName: string,
  answers: unknown,
  claim: Date,
  createLogo: typeof createStudioLogo,
) {
  const studio = await getLogoStudio(userId);
  const existing = studio.logos.at(-1);
  if (existing) {
    await setBrandLogo(userId, existing.key, claim);
    return;
  }
  const created = await createLogo(userId, storeName, cleanAnswers(asRecord(answers)));
  if (created.ok) {
    await setBrandLogo(userId, created.key, claim);
    return;
  }
  // A tentativa pode ter sido cobrada mesmo se a imagem não chegou ao armazenamento.
  const latest = await getLogoStudio(userId);
  const retry = latest.generations < MAX_GENERATIONS || latest.logos.length > 0;
  await db
    .update(storeBrand)
    .set({
      logoNextAttemptAt: retry ? new Date(Date.now() + RETRY_AFTER_MS) : null,
      logoRetryScheduled: retry,
    })
    .where(and(eq(storeBrand.userId, userId), eq(storeBrand.logoNextAttemptAt, claim)));
}

/** Reserva uma por vez para não segurar a fila enquanto a IA desenha a primeira marca. */
async function claimBrandWithoutLogo() {
  return db.transaction(async (tx) => {
    const [brand] = await tx
      .select({ userId: user.id, name: storeBrand.name, answers: storeOnboarding.answers })
      .from(storeBrand)
      .innerJoin(user, eq(user.id, storeBrand.userId))
      .innerJoin(storeOnboarding, eq(storeOnboarding.userId, user.id))
      .leftJoin(logoStudio, eq(logoStudio.userId, user.id))
      .where(
        and(
          activeStudent(),
          sql`${storeBrand.completedAt} is not null`,
          isNull(storeBrand.logoImage),
          sql`${storeBrand.name} is not null`,
          or(isNull(storeBrand.logoNextAttemptAt), lte(storeBrand.logoNextAttemptAt, new Date())),
          // Sem logo guardado, só enquanto houver criação sobrando (o limite segura o custo).
          or(
            sql`jsonb_array_length(coalesce(${logoStudio.logos}, '[]'::jsonb)) > 0`,
            sql`coalesce(${logoStudio.generations}, 0) < ${MAX_GENERATIONS}`,
          ),
        ),
      )
      .orderBy(asc(storeBrand.updatedAt), asc(storeBrand.userId))
      .limit(1)
      .for('update', { of: storeBrand, skipLocked: true });
    if (!brand?.name) return null;
    const claim = new Date(Date.now() + CLAIM_MS);
    await tx
      .update(storeBrand)
      .set({ logoNextAttemptAt: claim, logoRetryScheduled: false })
      .where(eq(storeBrand.userId, brand.userId));
    return { ...brand, name: brand.name, claim };
  });
}

/**
 * O trabalho do worker: confirma as marcas pela metade e faz os logos que faltam, um de cada vez
 * (cada um espera a IA). Devolve quantos logos tentou. `createLogo`: quem desenha (os testes trocam,
 * pra não chamar a IA).
 */
export async function processAutomaticBrands(
  shouldContinue: () => boolean = () => true,
  createLogo: typeof createStudioLogo = createStudioLogo,
) {
  await confirmPendingBrands(shouldContinue);
  let tried = 0;
  while (tried < BATCH && shouldContinue()) {
    const brand = await claimBrandWithoutLogo();
    if (!brand) break;
    tried += 1;
    await createBrandLogo(brand.userId, brand.name, brand.answers, brand.claim, createLogo);
  }
  return tried;
}
