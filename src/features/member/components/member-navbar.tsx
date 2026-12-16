import { SiteNavbar } from '@/components/brand/site-navbar';
import { ThemeToggleButton } from '@/features/theme/theme-toggle-button';
import { staffPanelLinkOf } from '@/features/staff/staff-access';
import { AccountMenu } from './account-menu';

/** Quem está logada, como a barra do topo mostra (o `user` da sessão serve direto). */
export type NavbarAccount = {
  name: string;
  preferredName?: string | null | undefined;
  email: string;
  image?: string | null | undefined;
  /** Papéis da conta (`user.role`), pra mostrar o atalho da equipe no menu. */
  role?: string | null | undefined;
};

/** The member header shows the brand and account controls. */
export function MemberNavbar({
  account,
  hasSidebar = false,
  sticky = false,
  mascot = true,
}: {
  account: NavbarAccount;
  hasSidebar?: boolean;
  /** Presa no topo ao rolar (as áreas, que têm páginas longas). */
  sticky?: boolean;
  /** Falso mostra a logo da Escala Shop no lugar do mascote (curso do Zé Mauro). */
  mascot?: boolean;
}) {
  return (
    <SiteNavbar hasSidebar={hasSidebar} sticky={sticky} mascot={mascot}>
      <div className="flex items-center gap-1">
        <ThemeToggleButton />
        <AccountMenu
          name={account.preferredName?.trim() || account.name}
          email={account.email}
          image={account.image}
          staffPanel={staffPanelLinkOf(account.role)}
        />
      </div>
    </SiteNavbar>
  );
}
