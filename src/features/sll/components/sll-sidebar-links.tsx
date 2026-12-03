'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChartNoAxesCombined,
  CirclePlay,
  GraduationCap,
  Library,
  LockKeyhole,
  MessagesSquare,
  ShoppingBag,
  Store,
  Video,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { COMMUNITY_TITLE, SLL_COMMUNITY_PATH } from '@/features/community/model';
import { PRODUCTS } from '@/features/products/catalog';
import { CourseSectionDisclosure } from '@/features/member/components/course-section-disclosure';
import { cn } from '@/lib/utils';
import type { SllCopy } from '../copy';
import { MENTORSHIP_PATH, MENTORSHIP_TITLE } from '../mentorship';
import { sllSidebarSection } from '../sidebar-section';

type Destination = {
  href: string;
  label: string;
  icon?: LucideIcon;
  exact?: boolean;
  /** Etapa ainda fechada: o texto diz o que falta pra abrir. */
  lockHint?: string | undefined;
};
type Stage = Destination & { lessonIds: string[] };

const methodPath = '/sll/metodo';
const focusClass =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const itemClass =
  'flex min-h-11 items-center gap-2 rounded-xl py-1.5 ps-2.5 pe-1 text-sm leading-snug wrap-anywhere motion-safe:transition-colors';
const activeItemClass =
  'relative bg-primary-soft font-semibold text-link before:absolute before:inset-y-1 before:start-0 before:w-1 before:rounded-e-full before:bg-link forced-colors:before:bg-[Highlight]';

function SidebarLink({
  item,
  current,
  pathname,
  ancestor = false,
  className,
}: {
  item: Destination;
  current: boolean;
  pathname: string;
  ancestor?: boolean;
  className?: string | undefined;
}) {
  const Icon = item.icon;

  // Como no vídeo de boas-vindas: a etapa fechada fica no menu, mas não abre. O aviso aparece ao
  // passar o mouse e é lido junto do nome; a mesma regra está nos cartões do Método.
  if (item.lockHint && !current) {
    return (
      <span
        className={cn(itemClass, 'cursor-not-allowed text-muted-foreground', className)}
        title={item.lockHint}
      >
        <span className="min-w-0">{item.label}</span>
        <LockKeyhole aria-hidden="true" className="ms-auto size-4 shrink-0" />
        <span className="sr-only">{`(bloqueada. ${item.lockHint}.)`}</span>
      </span>
    );
  }

  return (
    <Link
      aria-current={current ? (pathname === item.href ? 'page' : 'true') : undefined}
      className={cn(
        itemClass,
        focusClass,
        current ? activeItemClass : 'hover:bg-muted',
        ancestor && 'font-semibold text-link',
        !Icon && !current && 'text-muted-foreground',
        className,
      )}
      href={item.href}
      prefetch={item.href === SLL_COMMUNITY_PATH ? false : null}
    >
      {Icon ? (
        <Icon
          aria-hidden="true"
          className={cn('size-5 shrink-0', !current && !ancestor && 'text-muted-foreground')}
        />
      ) : null}
      <span className="min-w-0">{item.label}</span>
      {item.lockHint ? (
        <>
          <LockKeyhole aria-hidden="true" className="ms-auto size-4 shrink-0" />
          <span className="sr-only">(bloqueada)</span>
        </>
      ) : null}
    </Link>
  );
}

function MethodNavigationItem({
  item,
  stages,
  currentHref,
  pathname,
}: {
  item: Destination;
  stages: Stage[];
  currentHref: string | undefined;
  pathname: string;
}) {
  const inStage = stages.some((stage) => stage.href === currentHref);
  const initiallyOpen = inStage || currentHref === item.href;

  if (!stages.length) {
    return (
      <li>
        <SidebarLink item={item} current={currentHref === item.href} pathname={pathname} />
      </li>
    );
  }

  return (
    <li className="relative grid grid-cols-1">
      <SidebarLink
        item={item}
        current={currentHref === item.href}
        pathname={pathname}
        ancestor={inStage}
        className="col-start-1 row-start-1 pe-11"
      />
      <details
        className="group/method col-start-1 row-start-2"
        open={initiallyOpen}
        data-instant-disclosure
      >
        <summary
          className={cn(
            'absolute inset-y-0 end-0 row-start-1 row-end-2 flex w-11 cursor-pointer list-none items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground',
            focusClass,
          )}
        >
          <span className="sr-only">Etapas do Método SLL</span>
          <ChevronDown
            aria-hidden="true"
            className="size-4 group-open/method:rotate-180 motion-safe:transition-transform"
          />
        </summary>
        <ul className="ms-5 space-y-0.5 border-s border-border ps-2 forced-colors:border-[CanvasText]">
          {stages.map((destination) => (
            <li key={destination.href}>
              <SidebarLink
                item={destination}
                current={currentHref === destination.href}
                pathname={pathname}
                className="pe-2"
              />
            </li>
          ))}
        </ul>
      </details>
    </li>
  );
}

export function SllSidebarLinks({
  variant,
  stages,
  copy,
  hasZeCourse,
  hasStore,
  hasResources,
  hasPlan,
}: {
  variant: 'rail' | 'disclosure';
  stages: Stage[];
  copy: SllCopy;
  hasZeCourse: boolean;
  hasStore: boolean;
  hasResources: boolean;
  /** Ela já pediu o plano na Etapa 2: só então "Meu plano" entra no menu. */
  hasPlan: boolean;
}) {
  const pathname = usePathname();
  const groupId = useId();
  // "Comece aqui" abre o menu, antes dos grupos: é o primeiro passo de quem acabou de chegar.
  const start: Destination = {
    href: '/sll/comece-aqui',
    label: copy.sidebarWelcome,
    icon: CirclePlay,
  };
  // Os itens do vídeo de boas-vindas ficam no lugar gravado, no topo de cada grupo; o que veio
  // depois entra no fim do grupo a que pertence, em vez de uma lista solta sem título.
  const operation: Destination[] = [
    { href: '/sll', label: copy.sidebarPanel, icon: ChartNoAxesCombined, exact: true },
    { href: '/sll/minhas-lojas', label: copy.sidebarStores, icon: Store },
  ];
  // Antes do pedido, o plano mora na Etapa 2 (o botão "Abrir meu plano"): um item vazio no menu
  // confundia quem ainda não chegou lá.
  if (hasPlan) {
    operation.push({ href: '/sll/plano', label: 'Meu plano', icon: CalendarDays });
  }
  const method: Destination = { href: methodPath, label: copy.sidebarMethod, icon: GraduationCap };
  const learning: Destination[] = [
    { href: '/sll/cursos', label: copy.sidebarCourses, icon: Library },
  ];

  if (hasResources) {
    learning.unshift({ href: '/sll/recursos', label: copy.sidebarResources, icon: Wrench });
  }

  const together: Destination[] = [
    { href: SLL_COMMUNITY_PATH, label: COMMUNITY_TITLE, icon: MessagesSquare, exact: true },
    { href: MENTORSHIP_PATH, label: MENTORSHIP_TITLE, icon: Video },
  ];

  // As outras áreas da aluna, no lugar do antigo seletor acima do conteúdo.
  const otherAreas: Destination[] = [];
  if (hasStore) {
    otherAreas.push({
      href: PRODUCTS['loja-pronta'].path,
      label: PRODUCTS['loja-pronta'].name,
      // A sacola, como no cartão "Minha loja" do painel: a loja (Store) já marca Minhas Lojas.
      icon: ShoppingBag,
    });
  }
  if (hasZeCourse) {
    otherAreas.push({ href: '/ze-mauro', label: 'Curso do Zé Mauro', icon: BookOpen });
  }

  const section = sllSidebarSection(pathname, stages);
  const destinations = [
    start,
    ...stages,
    ...operation,
    method,
    ...learning,
    ...together,
    ...otherAreas,
  ];
  const current =
    destinations.find((item) => item.href === section) ??
    destinations.find((item) => !item.exact && section.startsWith(`${item.href}/`));
  const groupLabelClass =
    'px-2.5 text-sm font-semibold tracking-wider text-muted-foreground uppercase';
  const links = (items: Destination[]) =>
    items.map((item) => (
      <li key={item.href}>
        <SidebarLink item={item} current={current?.href === item.href} pathname={pathname} />
      </li>
    ));
  // Cada lista é nomeada pelo título do grupo: o leitor de tela anuncia “Aprender, lista”.
  const group = (key: string, title: string, children: ReactNode) => (
    <div>
      <p id={`${groupId}-${key}`} className={groupLabelClass}>
        {title}
      </p>
      <ul aria-labelledby={`${groupId}-${key}`} className="mt-1 space-y-0.5">
        {children}
      </ul>
    </div>
  );

  const navigation = (
    <nav aria-label="Seções do SLL" className="flex flex-col gap-4">
      <ul>{links([start])}</ul>
      {group('operation', 'Minha operação', links(operation))}
      {group(
        'learning',
        'Aprender',
        <>
          <MethodNavigationItem
            key={pathname}
            item={method}
            stages={stages}
            currentHref={current?.href}
            pathname={pathname}
          />
          {links(learning)}
        </>,
      )}
      {group('together', 'Comunidade', links(together))}
      {otherAreas.length ? group('areas', 'Outras áreas', links(otherAreas)) : null}
    </nav>
  );

  if (variant === 'rail') {
    return navigation;
  }

  return (
    <CourseSectionDisclosure key={pathname} label="Seções do SLL" current={current?.label}>
      {navigation}
    </CourseSectionDisclosure>
  );
}
