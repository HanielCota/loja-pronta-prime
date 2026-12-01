import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Breadcrumb, type Crumb } from './breadcrumb';
import type { ProductId } from '@/config/products';
import { MemberNavbar, type NavbarAccount } from './member-navbar';
import { AreaSwitcher } from './area-switcher';
import {
  MEMBER_AREA_COLUMN_GAP,
  MEMBER_AREA_GUTTERS,
  MEMBER_AREA_MAX_WIDTH,
  MEMBER_AREA_SIDEBAR_COLUMNS,
} from '@/lib/member-layout';
import { PageMain } from '@/components/ui/page-main';

/** Cartão branco das áreas; no alto contraste, a borda desenha o que a sombra desenhava. */
export const panelCard =
  'flex flex-col rounded-card bg-card p-6 shadow-card sm:p-8 forced-colors:border forced-colors:border-[CanvasText]';
/** Etiqueta de situação ("Em breve", "Em montagem"): a mesma em todas as telas das áreas. */
export const statusBadge =
  'inline-flex w-fit rounded-full border border-border px-3 py-1 text-sm font-medium text-muted-foreground';
/** Título de seção dentro de um cartão ("Ferramentas", "Seu caminho no curso"). */
export const sectionTitleClass = 'text-body font-semibold text-foreground';

type AreaShellProps = {
  /** Quem está logada (a barra do topo). */
  account: NavbarAccount;
  /** Members with both products can switch areas or return to the product lobby from the profile. */
  hasChoice: boolean;
  /** A área de produto em que ela está (a Loja Pronta ou o SLL). */
  area?: ProductId | undefined;
  memberNavigation?: ReactNode;
  /** Nome do produto, em cima do título (sem ele, o título fala sozinho). */
  product?: string | undefined;
  /** Nome da página na trilha ("Início › Loja Pronta"); sem ele, o produto ou o título. */
  crumb?: string | undefined;
  /** O assunto da área (o nome da loja, "As aulas abrem em breve"). */
  title: string;
  /** A saudação e o que a página mostra (opcional). */
  intro?: string | undefined;
  /** Cabeçalho próprio no lugar do título (o perfil mostra quem ela é); o título fica na trilha. */
  header?: ReactNode;
  /** Destaque mostrado antes do cabeçalho, usado pelo painel do SLL. */
  beforeHeader?: ReactNode;
  /** Uma coluna estreita, de lista de ajustes (o perfil), em vez da largura das áreas. */
  narrow?: boolean;
  /** Navegação lateral de uma área, fornecida pela página no servidor. */
  sidebar?: ReactNode;
  /** Destino do atalho de teclado da área com navegação lateral. */
  contentId?: string | undefined;
  /** "Voltar ao SLL": no lugar da trilha, como nas páginas do SLL. */
  backLink?: { href: string; label: string } | undefined;
  children: ReactNode;
};

const START: Crumb = { href: '/', label: 'Início' };

/**
 * A barra do topo das áreas, em volta do conteúdo. Na Loja Pronta, mora no `layout.tsx` (fica
 * parada ao trocar de página, com o esboço de carregamento no lugar do conteúdo enquanto carrega); no
 * perfil, vem pelo `AreaShell`.
 */
export function AreaFrame({
  account,
  hasSidebar = false,
  memberNavigation,
  compactNavigation = false,
  sticky = true,
  children,
}: {
  account: NavbarAccount;
  hasSidebar?: boolean;
  memberNavigation?: ReactNode;
  compactNavigation?: boolean;
  sticky?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      {/* O mesmo atalho do SLL e do admin: quem usa teclado pula a barra do topo. */}
      <nav aria-label="Atalho para o conteúdo">
        <a
          href="#area-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-50 focus:rounded-full focus:bg-card focus:px-6 focus:py-3 focus:text-body focus:text-link focus:shadow-card focus:outline-2 focus:outline-ring"
        >
          Pular para o conteúdo
        </a>
      </nav>
      <MemberNavbar
        account={account}
        hasSidebar={hasSidebar || Boolean(memberNavigation && !compactNavigation)}
        sticky={sticky}
      />
      {memberNavigation ? (
        <div
          className={cn(
            'member-area-with-navigation mx-auto grid w-full gap-5 pt-6 sm:pt-8',
            compactNavigation ? 'max-w-[1040px]' : MEMBER_AREA_MAX_WIDTH,
            MEMBER_AREA_GUTTERS,
            MEMBER_AREA_SIDEBAR_COLUMNS,
            MEMBER_AREA_COLUMN_GAP,
          )}
        >
          {memberNavigation}
          <div className="min-w-0">{children}</div>
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/**
 * Moldura das áreas dos produtos (Loja Pronta e SLL) e do perfil: a barra do topo, a trilha (ou o
 * nome do produto) acima do título, onde ela está, e o conteúdo.
 */
export function AreaShell({ account, memberNavigation, ...page }: AreaShellProps) {
  return (
    <AreaFrame
      account={account}
      hasSidebar={Boolean(page.sidebar)}
      memberNavigation={memberNavigation}
      compactNavigation={Boolean(memberNavigation && page.narrow)}
    >
      <AreaPage {...page} />
    </AreaFrame>
  );
}

/**
 * O que fica dentro da barra do topo: a trilha (ou o nome do produto) acima do título, onde ela
 * está, e o conteúdo. As páginas da Loja Pronta usam direto, com a barra no `layout.tsx`.
 */
export function AreaPage({
  hasChoice,
  area,
  product,
  crumb,
  title,
  intro,
  header,
  beforeHeader,
  narrow,
  sidebar,
  contentId,
  backLink,
  children,
}: Omit<AreaShellProps, 'account' | 'memberNavigation'>) {
  const switcher = hasChoice && area ? <AreaSwitcher current={area} /> : null;
  const navigation = backLink ? (
    <Button
      asChild
      className="-ml-2 w-fit px-2 text-sm whitespace-normal"
      size="inline"
      variant="ghost"
    >
      <Link href={backLink.href}>
        <ArrowLeft aria-hidden="true" />
        {backLink.label}
      </Link>
    </Button>
  ) : hasChoice && area ? null : hasChoice ? (
    <Breadcrumb trail={[START]} current={crumb ?? product ?? title} />
  ) : product ? (
    <p className="text-body font-medium text-muted-foreground">{product}</p>
  ) : null;
  const pageHeading = header ?? (
    <>
      <h1 className="text-title font-semibold text-balance sm:text-title-lg">{title}</h1>
      {intro ? (
        <p className="max-w-[60ch] text-body text-pretty text-muted-foreground">{intro}</p>
      ) : null}
    </>
  );
  const content = (
    <>
      {beforeHeader ? (
        <>
          {switcher}
          {navigation}
          {beforeHeader}
          <div className="flex flex-col gap-2">{pageHeading}</div>
        </>
      ) : (
        <div className="flex flex-col gap-2">
          {switcher}
          {navigation}
          {pageHeading}
        </div>
      )}
      {children}
    </>
  );
  return (
    <PageMain
      id="area-content"
      tabIndex={-1}
      className={cn(
        'mx-auto w-full pt-6 pb-12 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring in-[.member-area-with-navigation]:px-0! in-[.member-area-with-navigation]:pt-0! sm:pt-8',
        MEMBER_AREA_GUTTERS,
        sidebar ? MEMBER_AREA_MAX_WIDTH : narrow ? 'max-w-[688px]' : 'max-w-[1040px]',
      )}
    >
      {sidebar ? (
        <div className={cn('grid gap-6', MEMBER_AREA_SIDEBAR_COLUMNS, MEMBER_AREA_COLUMN_GAP)}>
          {sidebar}
          <div
            id={contentId}
            tabIndex={contentId ? -1 : undefined}
            className="flex min-w-0 flex-col gap-8 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
          >
            {content}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-8">{content}</div>
      )}
    </PageMain>
  );
}

/**
 * Telas de dentro com o conteúdo no meio (a escolha de área, o aviso de acesso não liberado): o
 * mesmo topo das áreas, e o conteúdo centralizado no espaço que sobra.
 */
export function CenteredMemberPage({
  account,
  children,
  wide,
  trail,
  current,
  memberNavigation,
}: {
  account: NavbarAccount;
  children: ReactNode;
  wide?: boolean;
  /** Os passos antes desta página na trilha (sem eles, não há trilha). */
  trail?: Crumb[] | undefined;
  /** O nome desta página na trilha. */
  current?: string | undefined;
  memberNavigation?: ReactNode;
}) {
  return (
    <AreaFrame account={account} memberNavigation={memberNavigation} sticky={false}>
      {trail && current ? (
        // No topo, alinhada com a marca: o conteúdo abaixo fica no meio da tela.
        <div className="mx-auto w-full max-w-[1040px] px-4 pt-6 sm:px-6 sm:pt-8">
          <Breadcrumb trail={trail} current={current} />
        </div>
      ) : null}
      <PageMain
        id="area-content"
        tabIndex={-1}
        className={cn(
          'mx-auto flex w-full flex-1 flex-col justify-center gap-6 px-4 py-8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring in-[.member-area-with-navigation]:px-0! in-[.member-area-with-navigation]:pt-0! sm:px-6 sm:py-12',
          wide ? 'max-w-[1040px]' : 'max-w-[512px] lg:max-w-[688px]',
        )}
      >
        {children}
      </PageMain>
    </AreaFrame>
  );
}
