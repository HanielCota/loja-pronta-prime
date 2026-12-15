import { hasAdminRole } from '@/lib/account-roles';

/**
 * A área nova do SLL entra como cópia: primeiro só o dono, a Pri e quem estiver na lista olham
 * (`preview`); quando aprovarem, `on` troca para todas as alunas. `off` volta a área antiga.
 */
export type SllNewAreaMode = 'off' | 'preview' | 'on';

export function canSeeSllNewArea({
  mode,
  previewEmails,
  email,
  role,
}: {
  mode: SllNewAreaMode;
  /** E-mails separados por vírgula, como em PLATFORM_OWNER_EMAILS. */
  previewEmails: string;
  email: string | null | undefined;
  role: string | null | undefined;
}) {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  if (hasAdminRole(role)) return true;
  const normalized = email?.trim().toLocaleLowerCase('pt-BR');
  if (!normalized) return false;
  return previewEmails
    .split(',')
    .map((item) => item.trim().toLocaleLowerCase('pt-BR'))
    .some((item) => item.length > 0 && item === normalized);
}
