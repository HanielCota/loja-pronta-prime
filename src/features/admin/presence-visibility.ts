import { isPlatformOwner } from '@/features/staff/staff-access';

/**
 * Esconder alguém da lista "Online agora" é decisão de dono da plataforma (PLATFORM_OWNER_EMAILS,
 * com o e-mail confirmado e a função de admin). A lista vem da configuração, não do código: trocar
 * quem cuida disso não exige versão nova, e um e-mail ainda não confirmado não ganha o poder.
 */
export function canManagePresenceVisibility(
  account: {
    email?: string | null | undefined;
    emailVerified?: boolean | null | undefined;
    role?: string | null | undefined;
  },
  owners: readonly string[],
): boolean {
  return isPlatformOwner(account, owners);
}
