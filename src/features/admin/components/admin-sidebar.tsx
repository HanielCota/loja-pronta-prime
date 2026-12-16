'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, type MouseEvent } from 'react';
import {
  Archive,
  BookOpen,
  Boxes,
  Bug,
  BriefcaseBusiness,
  ChartColumn,
  ChevronDown,
  Clapperboard,
  ContactRound,
  FileText,
  Gauge,
  GraduationCap,
  History,
  Images,
  KeyRound,
  LayoutDashboard,
  LayoutTemplate,
  LibraryBig,
  ListChecks,
  Mail,
  MessageCircle,
  Package,
  Store,
  PanelLeft,
  Plug,
  PlugZap,
  Radio,
  ReceiptText,
  Rocket,
  ShoppingCart,
  UserRound,
  UsersRound,
  Video,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { StaffPermission } from '@/features/staff/staff-access';
import { OnlineCountBadge } from './online-count-badge';
import { adminSectionFor, type AdminSection } from '../admin-section';

export type { AdminSection } from '../admin-section';

/** `requires`: `admin` (só administrador) ou a permissão de equipe que a página confere. */
type NavLink = {
  href: string;
  label: string;
  section: AdminSection;
  Icon: LucideIcon;
  requires: 'admin' | StaffPermission;
};

/**
 * Cada item tem o próprio ícone, diferente do grupo e dos outros itens: com o mesmo desenho
 * (Alunas e Contas, Conteúdo e Cursos), o menu ficava mais difícil de percorrer com os olhos.
 */
type NavGroup = {
  id: 'panel' | 'students' | 'sales' | 'content' | 'operations' | 'integrations';
  label: string;
  Icon: LucideIcon;
  links: readonly NavLink[];
};

/** O que a conta pode ver no menu: o servidor manda, a página confere de novo. */
export type AdminMenuAccess = { admin: boolean; permissions: readonly StaffPermission[] };

const groups: readonly NavGroup[] = [
  {
    id: 'panel',
    label: 'Painel',
    Icon: LayoutDashboard,
    links: [
      {
        href: '/admin',
        label: 'Visão geral',
        section: 'overview',
        Icon: Gauge,
        requires: 'admin',
      },
      {
        href: '/admin/online',
        label: 'Online agora',
        section: 'online',
        Icon: Radio,
        requires: 'admin',
      },
      {
        href: '/admin/metricas',
        label: 'Métricas do SLL',
        section: 'sll-metrics',
        Icon: ChartColumn,
        requires: 'admin',
      },
      {
        href: '/admin/novidades',
        label: 'Novidades',
        section: 'updates',
        Icon: History,
        requires: 'admin',
      },
      {
        href: '/admin/emails',
        label: 'E-mails',
        section: 'emails',
        Icon: Mail,
        requires: 'admin',
      },
      {
        href: '/admin/erros',
        label: 'Erros',
        section: 'errors',
        Icon: Bug,
        requires: 'admin',
      },
    ],
  },
  {
    id: 'students',
    label: 'Alunas',
    Icon: UsersRound,
    links: [
      {
        href: '/admin/contas',
        label: 'Contas',
        section: 'accounts',
        Icon: UserRound,
        requires: 'admin',
      },
      {
        href: '/admin/acessos',
        label: 'Acessos das alunas',
        section: 'access',
        Icon: KeyRound,
        requires: 'admin',
      },
      {
        href: '/admin/suporte/configuracoes',
        label: 'Suporte no WhatsApp',
        section: 'support-settings',
        Icon: MessageCircle,
        requires: 'admin',
      },
    ],
  },
  {
    id: 'sales',
    label: 'Vendas',
    Icon: ReceiptText,
    links: [
      {
        href: '/leads',
        label: 'Contatos',
        section: 'leads',
        Icon: ContactRound,
        requires: 'admin',
      },
      {
        href: '/admin/hotmart',
        label: 'Compras da Hotmart',
        section: 'hotmart',
        Icon: ShoppingCart,
        requires: 'admin',
      },
    ],
  },
  {
    id: 'content',
    label: 'Conteúdo',
    Icon: LibraryBig,
    links: [
      {
        href: '/admin?area=welcome',
        label: 'Comece aqui',
        section: 'welcome',
        Icon: Rocket,
        requires: 'admin',
      },
      {
        href: '/admin?area=method',
        label: 'Método SLL',
        section: 'method',
        Icon: BookOpen,
        requires: 'admin',
      },
      {
        href: '/admin?area=courses',
        // Curto no menu, pra caber numa linha; o título da página continua completo.
        label: 'Cursos',
        section: 'courses',
        Icon: GraduationCap,
        requires: 'admin',
      },
      {
        href: '/admin/mentoria',
        label: 'Mentoria com Zé Mauro',
        section: 'mentorship',
        Icon: Video,
        requires: 'admin',
      },
      {
        href: '/admin/experts',
        label: 'Especialistas e vídeos',
        section: 'experts',
        Icon: Clapperboard,
        requires: 'admin',
      },
      {
        href: '/admin/banners',
        label: 'Banners do painel',
        section: 'banners',
        Icon: Images,
        requires: 'admin',
      },
      {
        href: '/admin/textos',
        label: 'Textos das páginas',
        section: 'texts',
        Icon: FileText,
        requires: 'admin',
      },
      {
        href: '/admin/recursos',
        label: 'Recursos',
        section: 'resources',
        Icon: Wrench,
        requires: 'admin',
      },
      // Ícone próprio: o de livros já é dos cursos.
      {
        href: '/admin/arquivados',
        label: 'Itens arquivados',
        section: 'archived',
        Icon: Archive,
        requires: 'admin',
      },
    ],
  },
  {
    id: 'operations',
    label: 'Operação',
    Icon: BriefcaseBusiness,
    links: [
      {
        href: '/admin/lojas',
        label: 'Lojas automáticas',
        section: 'store-setups',
        Icon: Store,
        requires: 'stores.deliver',
      },
      {
        href: '/admin/entregas',
        label: 'Entregas de lojas',
        section: 'store-deliveries',
        Icon: Package,
        requires: 'stores.deliver',
      },
      {
        href: '/admin/modelos-de-loja',
        label: 'Modelos de loja',
        section: 'store-templates',
        Icon: LayoutTemplate,
        requires: 'stores.deliver',
      },
      {
        href: '/admin/assistente',
        label: 'Planos e operação',
        section: 'assistant',
        Icon: ListChecks,
        requires: 'admin',
      },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrações',
    Icon: Plug,
    links: [
      {
        href: '/admin/bling',
        label: 'Conexão Bling',
        section: 'bling',
        Icon: PlugZap,
        requires: 'admin',
      },
      {
        href: '/admin/sellbridge',
        label: 'SellBridge',
        section: 'sellbridge',
        Icon: Boxes,
        requires: 'admin',
      },
    ],
  },
];

function visibleGroups(access: AdminMenuAccess): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      links: group.links.filter((link) =>
        link.requires === 'admin' ? access.admin : access.permissions.includes(link.requires),
      ),
    }))
    .filter((group) => group.links.length > 0);
}

const menuRow =
  'flex min-h-11 items-center gap-3 rounded-2xl px-3 py-2 text-body text-foreground outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-150';
const groupPreferenceKey = 'admin-task-menu-open-group';
const legacyGroupPreferences = ['content', 'operations'] as const;

function rememberGroup(event: MouseEvent<HTMLElement>, id: NavGroup['id']) {
  const disclosure = event.currentTarget.closest('details');

  if (!disclosure) {
    return;
  }

  // The click records the user's choice before the browser toggles the disclosure.
  try {
    localStorage.setItem(groupPreferenceKey, disclosure.open ? '' : id);
  } catch {
    // The native accordion still works when storage is unavailable.
  }
}

function NavLinks({
  links,
  current,
  nested = false,
}: {
  links: readonly NavLink[];
  current: AdminSection | undefined;
  nested?: boolean;
}) {
  return (
    <ul className={cn('flex flex-col gap-1', nested && 'ps-8 pt-1')}>
      {links.map(({ href, label, section, Icon }) => (
        <li key={href}>
          <Link
            aria-current={current === section ? 'page' : undefined}
            className={cn(
              menuRow,
              current === section
                ? 'bg-primary-soft font-semibold text-link hover:bg-primary/15'
                : 'hover:bg-muted',
            )}
            href={href}
          >
            <Icon aria-hidden="true" className="size-5 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{label}</span>
            {/* Quantas pessoas estão online, atualizado sozinho. */}
            {section === 'online' ? <OnlineCountBadge /> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Navigation({
  current,
  menu,
  variant,
}: {
  current: AdminSection | undefined;
  menu: readonly NavGroup[];
  variant: 'rail' | 'disclosure';
}) {
  const navigation = useRef<HTMLElement>(null);
  const currentGroup = menu.find(
    (group) => group.id !== 'panel' && group.links.some((link) => link.section === current),
  )?.id;

  useEffect(() => {
    if (!current || currentGroup || !navigation.current) {
      return;
    }

    try {
      const preferred =
        localStorage.getItem(groupPreferenceKey) ??
        legacyGroupPreferences.find((id) => localStorage.getItem(`admin-menu-${id}`) === 'open');
      const disclosure = Array.from(
        navigation.current.querySelectorAll<HTMLDetailsElement>('details[data-menu-group]'),
      ).find((element) => element.dataset.menuGroup === preferred);

      if (disclosure) {
        disclosure.open = true;
      }
    } catch {
      // Storage is optional and never affects the active section.
    }
  }, [current, currentGroup]);

  useEffect(() => {
    if (!current || variant !== 'rail') {
      return;
    }

    const scroller = navigation.current?.closest<HTMLElement>('[data-admin-rail-scroll]');
    const active = navigation.current?.querySelector('[aria-current="page"]');

    if (!scroller || !active) {
      return;
    }

    const revealCurrent = () => {
      const viewport = scroller.getBoundingClientRect();
      const item = active.getBoundingClientRect();

      if (!viewport.height || !item.height) {
        return;
      }

      // Keep the current section clear of the scroll fade without scrolling the page.
      const inset = Math.min(40, Math.max(0, (viewport.height - item.height) / 2));
      const above = item.top - (viewport.top + inset);
      const below = item.bottom - (viewport.bottom - inset);

      if (above < 0) {
        scroller.scrollTop += above;
      } else if (below > 0) {
        scroller.scrollTop += below;
      }
    };
    const observer = new ResizeObserver(revealCurrent);
    observer.observe(scroller);
    revealCurrent();

    return () => observer.disconnect();
  }, [current, variant]);

  return (
    <nav ref={navigation} aria-label="Seções da administração" className="flex flex-col gap-1">
      {menu.map(({ id, label, Icon, links }) =>
        id === 'panel' ? (
          <div key={id} className="mb-2">
            <p className="mb-2 px-3 text-sm font-semibold text-muted-foreground">{label}</p>
            <NavLinks current={current} links={links} />
          </div>
        ) : (
          <details
            className="group/menu"
            data-menu-group={id}
            key={`${id}-${current ?? ''}`}
            name={`admin-task-menu-${variant}`}
            open={currentGroup === id || undefined}
          >
            <summary
              className={cn(menuRow, 'cursor-pointer font-semibold hover:bg-muted')}
              onClick={(event) => rememberGroup(event, id)}
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
              <ChevronDown
                aria-hidden="true"
                className="size-5 shrink-0 text-muted-foreground group-open/menu:rotate-180 motion-safe:transition-transform motion-safe:duration-150"
              />
            </summary>
            <NavLinks current={current} links={links} nested />
          </details>
        ),
      )}
    </nav>
  );
}

export function AdminSidebar({
  variant,
  access,
}: {
  variant: 'rail' | 'disclosure';
  access: AdminMenuAccess;
}) {
  const current = adminSectionFor(usePathname(), useSearchParams().get('area'));
  const menu = visibleGroups(access);

  if (variant === 'rail') {
    return <Navigation current={current} menu={menu} variant={variant} />;
  }

  const currentLabel = menu
    .map((group) => group.links.find((link) => link.section === current)?.label)
    .find((label) => label !== undefined);
  return (
    <details
      key={current}
      className="group/sections rounded-card bg-card p-4 shadow-card forced-colors:border forced-colors:border-[CanvasText]"
    >
      <summary className="flex min-h-11 cursor-pointer items-center gap-3 px-3 text-body font-semibold text-foreground outline-none hover:text-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors motion-safe:duration-150">
        {/* Abre a lista de seções (a do lado esquerdo no computador). */}
        <PanelLeft aria-hidden="true" className="size-5 shrink-0 text-link" />
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          Seções do painel
          {currentLabel ? (
            <span className="text-sm font-normal text-muted-foreground">{currentLabel}</span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="ms-auto size-5 shrink-0 text-muted-foreground group-open/sections:rotate-180 motion-safe:transition-transform motion-safe:duration-150"
        />
      </summary>
      <div className="mt-4 border-t border-border pt-4">
        <Navigation current={current} menu={menu} variant={variant} />
      </div>
    </details>
  );
}
