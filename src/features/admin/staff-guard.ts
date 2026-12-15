import { isPlatformOwner, isStaffRole } from '@/features/staff/staff-access';

export type StaffGuardAccount = {
  email?: string | null | undefined;
  emailVerified?: boolean | null | undefined;
  role?: string | null | undefined;
};

export const OWNER_ACCOUNT_LOCKED =
  'A conta de um dono da plataforma só pode ser mudada por ele mesmo.';
export const OWNER_ONLY_STAFF_CHANGE = 'Só um dono da plataforma pode mudar contas da equipe.';

/**
 * Um admin comum cuida das alunas, não da equipe. Sem essa trava, um admin trocava o e-mail de
 * outro (até do dono), pedia a recuperação de senha e entrava na conta dele. Por isso:
 * - a conta de um dono nunca é mudada por outra pessoa;
 * - mudar uma pessoa da equipe, ou tornar alguém admin, exige um dono (PLATFORM_OWNER_EMAILS).
 * Devolve a mensagem de recusa, ou `null` quando pode seguir.
 */
export function staffChangeRefusal(
  actor: StaffGuardAccount,
  target: StaffGuardAccount,
  owners: readonly string[],
  options: { promoting?: boolean } = {},
): string | null {
  if (isPlatformOwner(target, owners)) return OWNER_ACCOUNT_LOCKED;
  const touchesStaff = isStaffRole(target.role) || options.promoting === true;
  if (touchesStaff && !isPlatformOwner(actor, owners)) return OWNER_ONLY_STAFF_CHANGE;
  return null;
}

/** Quem é da equipe precisa confirmar o e-mail novo: isso impede trocar por uma caixa de outra pessoa. */
export function mustReverifyEmail(target: StaffGuardAccount, emailChanged: boolean): boolean {
  return emailChanged && isStaffRole(target.role);
}
