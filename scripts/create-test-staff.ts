/**
 * Create a test staff account in the development database.
 *
 *   bun run dev:equipe <email> <password> [--cargo=atendente|supervisor|admin] [--nome="Ana"]
 *
 * Defaults to support agent. Keep the existing command options for development workflows.
 */
import { auth } from '@/server/auth/auth';

if (process.env.NODE_ENV === 'production') {
  console.error('This command is for development only.');
  process.exit(1);
}

const STAFF_ROLES = new Map<string, 'support_agent' | 'support_supervisor' | 'admin'>([
  ['atendente', 'support_agent'],
  ['supervisor', 'support_supervisor'],
  ['admin', 'admin'],
]);

const args = process.argv.slice(2);
const [email, password] = args.filter((arg) => !arg.startsWith('--'));
const roleFlag = args.find((arg) => arg.startsWith('--cargo='));
const nameFlag = args.find((arg) => arg.startsWith('--nome='));
const roleName = roleFlag?.slice('--cargo='.length) ?? 'atendente';
const role = STAFF_ROLES.get(roleName);

if (!email || !password || !role) {
  console.error(
    'Usage: bun run dev:equipe <email> <password> [--cargo=atendente|supervisor|admin] [--nome="Ana"]',
  );
  process.exit(1);
}

const name = nameFlag ? nameFlag.slice('--nome='.length) : `Equipe ${roleName}`;

const { user } = await auth.api.createUser({
  body: {
    email,
    password,
    name,
    // The admin plugin's types omit custom staff roles, which the account field supports.
    role: role as 'admin',
    data: { emailVerified: true, mustChangePassword: false },
  },
});

console.log(`Created test staff account ${user.id} with role ${role}.`);
process.exit(0);
