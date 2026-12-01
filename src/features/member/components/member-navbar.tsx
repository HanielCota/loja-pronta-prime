import { SiteNavbar } from '@/components/brand/site-navbar';
import { ThemeToggleButton } from '@/features/theme/theme-toggle-button';
import { staffPanelLinkOf } from '@/features/staff/staff-access';
import { AccountMenu } from './account-menu';
import { CommunityNav, type CommunityTab } from './area-nav';

/** Quem está logada, como a barra do topo mostra (o `user` da sessão serve direto). */
export type NavbarAccount = {
  name: string;
  preferredName?: string | null | undefined;
  email: string;
  image?: string | null | undefined;
  /** Papéis da conta (`user.role`), pra mostrar o atalho da equipe no menu. */
  role?: string | null | undefined;
};

/** The member header shows account controls and the optional community link. */
export function MemberNavbar({
  account,
  hasSidebar = false,
  sticky = false,
  communityTab,
}: {
  account: NavbarAccount;
  hasSidebar?: boolean;
  /** Presa no topo ao rolar (as áreas, que têm páginas longas). */
  sticky?: boolean;
  communityTab?: CommunityTab | undefined;
}) {
  return (
    <SiteNavbar
      hasSidebar={hasSidebar}
      sticky={sticky}
      nav={communityTab ? <CommunityNav current={communityTab === 'current'} /> : undefined}
    >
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
