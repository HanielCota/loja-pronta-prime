import { randomBytes, randomUUID } from 'node:crypto';
import { expect } from '@playwright/test';
import { Pool } from 'pg';
import {
  HASHED_RESET_PASSWORD_PREFIX,
  passwordResetIdentifier,
} from '@/server/auth/password-reset-token';

/** Senha de todas as alunas criadas pelos testes. */
export const PASSWORD = 'senha-teste-123';

export type StudentKind =
  | 'aluna'
  | 'naoconfirmada'
  | 'desativada'
  | 'redefinir'
  | 'recover-native'
  | 'comemora'
  | 'primeiroacesso'
  | 'primeiroacessosenha'
  | 'primeiroacessoreset'
  | 'inicio'
  | 'forcasenha'
  | 'primeiroacessoabas'
  | 'bloqueadadepois'
  | 'sosll'
  | 'sllprogress'
  | 'semproduto'
  | 'lojafase3'
  | 'lojaboasvindas'
  | 'voltaarea'
  | 'doisprodutos'
  | 'doisprodutosmontagem'
  | 'doisprodutosrota'
  | 'primeiroacessoescolha'
  | 'conversa'
  | 'conversaretoma'
  | 'conversateclado'
  | 'conversasemjs'
  | 'conversasemloja'
  | 'travadaip'
  | 'loginsemjs'
  | 'primeiroacessosair'
  | 'redefinirnaoconfirmada'
  | 'falharede'
  | 'apinome'
  | 'conversatoques'
  | 'conversacor'
  | 'shopeeconta'
  | 'shopeeloja'
  | 'marca'
  | 'marcateclado'
  | 'marcavoz'
  | 'marcafonte'
  | 'marcasemlogo'
  | 'marcapersistencia'
  | 'marcafalha'
  | 'perfilnome'
  | 'perfilsenha'
  | 'perfilfotodesktoplight'
  | 'perfilfotodesktopdark'
  | 'perfilfotocelularlight'
  | 'perfilfotocelulardark'
  | 'perfilfotoinvalida'
  | 'perfilfotogrande'
  | 'perfilfotosemjs'
  | 'perfilfotooutra'
  | 'revisaconversa'
  | 'revisamarca'
  | 'brand-private-images'
  | 'revisatravada'
  | 'mascotesono';

/** Id desta execução, definido no global-setup: cada execução usa alunas próprias. */
export function runId(): string {
  const id = process.env.E2E_RUN_ID;
  if (!id) throw new Error('E2E_RUN_ID ausente: o global-setup não rodou.');
  return id;
}

export function studentEmail(kind: StudentKind | string): string {
  return `e2e-${runId()}-${kind}@teste.com`;
}

let pool: Pool | undefined;

export function database(): Pool {
  pool ??= new Pool({ connectionString: process.env.DATABASE_URL });
  return pool;
}

/** Um worker pode executar outro arquivo depois do afterAll: o próximo uso precisa de um pool novo. */
export async function closeDatabase(): Promise<void> {
  const current = pool;
  pool = undefined;
  await current?.end();
}

async function pendingResetAccount(email: string): Promise<string | undefined> {
  const { rows } = await database().query<{ value: string }>(
    `select v.value from verification v
       join "user" u on u.id = v.value
      where u.email = $1 and v.identifier like $2
      limit 1`,
    [email, `${HASHED_RESET_PASSWORD_PREFIX}%`],
  );
  return rows[0]?.value;
}

/** The real email contract is verified in integration tests. Issue a known link for browser tests. */
export async function seedBrowserResetToken(email: string): Promise<string> {
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (!url.pathname.startsWith('/loja_pronta_test_')) {
    throw new Error('An isolated test database is required.');
  }

  let userId: string | undefined;
  await expect
    .poll(async () => {
      userId = await pendingResetAccount(email);
      return userId;
    })
    .toBeDefined();

  const token = randomBytes(24).toString('base64url');
  await database().query(
    `insert into verification (id, identifier, value, expires_at)
     values ($1, $2, $3, (clock_timestamp() at time zone 'UTC') + interval '1 hour')`,
    [randomUUID(), passwordResetIdentifier(token), userId],
  );
  return token;
}
