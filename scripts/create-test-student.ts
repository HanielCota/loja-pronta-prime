/**
 * Create a test student in the development database.
 *
 *   bun run dev:aluna <email> <password> [--nao-confirmada] [--desativada] [--primeiro-acesso]
 *                     [--so-sll | --so-loja-pronta | --sem-produto] [--fase=<1-7>] [--marca]
 *
 * Defaults to both products and the first store phase. --marca preloads onboarding answers and
 * starts at the brand phase.
 */
import type { ProductId } from '@/config/products';
import { STORE_PHASES } from '@/config/store-phases';
import { auth } from '@/server/auth/auth';
import { db } from '@/server/db';
import { manualProductGrants, storeOnboarding, stores, studentProducts } from '@/server/db/schema';

if (process.env.NODE_ENV === 'production') {
  console.error('This command is for development only.');
  process.exit(1);
}

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith('--')));
const [email, password] = args.filter((arg) => !arg.startsWith('--'));

const phaseFlag = args.find((arg) => arg.startsWith('--fase='));
if (phaseFlag && flags.has('--marca')) {
  console.error(
    'Choose --marca or --fase. The --marca option already selects brand setup (phase 2).',
  );
  process.exit(1);
}

const phaseValue = phaseFlag?.slice('--fase='.length) ?? '1';
const phase = /^\d+$/.test(phaseValue) ? Number(phaseValue) : NaN;

if (!email || !password || !Number.isInteger(phase) || phase < 1 || phase > STORE_PHASES.length) {
  console.error(
    'Usage: bun run dev:aluna <email> <password> [--nao-confirmada] [--desativada] [--primeiro-acesso] [--so-sll | --so-loja-pronta | --sem-produto] [--fase=<1-7>] [--marca]',
  );
  process.exit(1);
}

const { user } = await auth.api.createUser({
  body: {
    email,
    password,
    name: 'Aluna Teste',
    role: 'user',
    data: {
      emailVerified: !flags.has('--nao-confirmada'),
      banned: flags.has('--desativada'),
      // Require a password change only when the first-access flag is provided.
      mustChangePassword: flags.has('--primeiro-acesso'),
    },
  },
});

const products: ProductId[] = flags.has('--sem-produto')
  ? []
  : flags.has('--so-sll')
    ? ['sll']
    : flags.has('--so-loja-pronta')
      ? ['loja-pronta']
      : ['sll', 'loja-pronta'];
if (products.length) {
  await db
    .insert(studentProducts)
    .values(products.map((product) => ({ userId: user.id, product })));
  await db.insert(manualProductGrants).values(
    products.map((product) => ({
      userId: user.id,
      product,
      expiresAt: new Date(Date.now() + 365 * 86400000),
    })),
  );
}

if (products.includes('loja-pronta')) {
  const startsAtBrand = flags.has('--marca');
  await db.insert(stores).values({ userId: user.id, phase: startsAtBrand ? 2 : phase });
  if (startsAtBrand) {
    await db.insert(storeOnboarding).values({
      userId: user.id,
      answers: {
        vendas: 'Nunca vendi',
        estilo: 'Delicado',
        cor: 'Rosa',
        sentimento: ['Acolhimento', 'Sofisticação'],
        toque: '',
      },
      whatsapp: '11987654321',
      completedAt: new Date(),
    });
  }
}

console.info(`Created test student ${user.id}. Products: ${products.join(', ') || 'none'}.`);
process.exit(0);
