import { verifyPassword } from 'better-auth/crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '@/server/db';
import { account, user } from '@/server/db/schema';
import { isRetiredStudentPassword } from './student-password';

/** A exceção de primeiro acesso não reativa senhas compartilhadas de contas antigas ou da equipe. */
export async function verifyAccountPassword(input: { hash: string; password: string }) {
  if (!(await verifyPassword(input))) return false;
  if (!isRetiredStudentPassword(input.password)) return true;

  const [student] = await db
    .select({ id: user.id })
    .from(account)
    .innerJoin(user, eq(user.id, account.userId))
    .where(
      and(
        eq(account.providerId, 'credential'),
        eq(account.password, input.hash),
        eq(user.role, 'user'),
        eq(user.banned, false),
        eq(user.emailVerified, true),
        eq(user.mustChangePassword, true),
        eq(user.usesDefaultStudentPassword, true),
      ),
    )
    .limit(1);
  return Boolean(student);
}
