import { hasAdminRole } from '@/lib/account-roles';

/**
 * Esconder alguém de "Online agora" é só da dona designada. O e-mail precisa estar confirmado:
 * um admin que trocasse o próprio e-mail para este, sem confirmar, não ganha o poder.
 */
export function canManagePresenceVisibility(account: {
  email: string;
  emailVerified?: boolean | null | undefined;
  role?: string | null | undefined;
}): boolean {
  return (
    account.email.trim().toLowerCase() === 'beedfialho@gmail.com' &&
    account.emailVerified === true &&
    hasAdminRole(account.role)
  );
}
