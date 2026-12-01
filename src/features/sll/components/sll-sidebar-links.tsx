'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  CirclePlay,
  GraduationCap,
  Headset,
  LayoutDashboard,
  MessagesSquare,
  Store,
  Video,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { useHydrated } from '@/hooks/use-hydrated';
import { cn } from '@/lib/utils';
import type { SllCopy } from '../copy';
import { MENTORSHIP_PATH, MENTORSHIP_TITLE } from '../mentorship';
import { sllSidebarSection } from '../sidebar-section';

type Destination = { href: string; label: string; icon?: LucideIcon; exact?: boolean };
type Stage = Destination & { lessonIds: string[] };

const methodPath = '/sll/metodo';
const focusClass =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const itemClass =
  'flex min-h-11 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-sm leading-snug wrap-anywhere motion-safe:transition-colors';
const activeItemClass =
  'relative bg-primary-soft font-semibold text-link before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-link forced-colors:before:bg-[Highlight]';

function SidebarLink({
  item,
  current,
  pathname,
  ancestor = false,
}: {
  item: Destination;
  current: boolean;
  pathname: string;
  ancestor?: boolean;
}) {
  const Icon = item.icon;

  return (
    <Link
      aria-current={current ? (pathname === item.href ? 'page' : 'true') : undefined}
      className={cn(
        itemClass,
        focusClass,
        current ? activeItemClass : 'hover:bg-muted',
        ancestor && 'font-semibold text-link',
        !Icon && !current && 'text-muted-foreground',
      )}
      href={item.href}
      prefetch={item.href === COMMUNITY_PATH ? false : null}
    >
      {Icon ? (
        <Icon
          aria-hidden="true"
          className={cn('size-5 shrink-0', !current && !ancestor && 'text-muted-foreground')}
        />
      ) : null}
      {item.label}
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
  const [expanded, setExpanded] = useState(currentHref === item.href || inStage);
  const stagesId = useId();
  const canToggle = useHydrated() && stages.length > 0;

  return (
    <li className={cn(canToggle && 'grid grid-cols-[minmax(0,1fr)_2.75rem] items-start gap-x-1')}>
      <SidebarLink
        item={item}
        current={currentHref === item.href || (inStage && !expanded)}
        pathname={pathname}
        ancestor={inStage && expanded}
      />
      {canToggle ? (
        <button
          type="button"
          aria-label="Etapas do Método SLL"
          aria-expanded={expanded}
          aria-controls={stagesId}
          onClick={() => setExpanded((open) => !open)}
          className={cn(
            'flex size-11 cursor-pointer items-center justify-center rounded-xl bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
            focusClass,
          )}
        >
          <ChevronDown
            aria-hidden="true"
            className={cn('size-5 motion-safe:transition-transform', expanded && 'rotate-180')}
          />
        </button>
      ) : null}
      {stages.length > 0 ? (
        <ul
          id={stagesId}
          hidden={!expanded}
          className="col-span-full ms-5 mt-1 mb-1 space-y-0.5 border-s border-border ps-2 forced-colors:border-[CanvasText]"
        >
          {stages.map((stage) => (
            <li key={stage.href}>
              <SidebarLink item={stage} current={currentHref === stage.href} pathname={pathname} />
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function SllSidebarLinks({
  variant,
  stages,
  copy,
  hasZeCourse,
}: {
  variant: 'rail' | 'disclosure';
  stages: Stage[];
  copy: SllCopy;
  hasZeCourse: boolean;
}) {
  const pathname = usePathname();
  const operation: Destination[] = [
    { href: '/sll', label: copy.sidebarPanel, icon: LayoutDashboard, exact: true },
    { href: '/sll/minhas-lojas', label: copy.sidebarStores, icon: Store },
    { href: '/sll/plano', label: 'Meu plano', icon: CalendarDays },
    { href: COMMUNITY_PATH, label: COMMUNITY_TITLE, icon: MessagesSquare, exact: true },
  ];
  const learning: Destination[] = [
    { href: '/sll/comece-aqui', label: copy.sidebarWelcome, icon: CirclePlay },
    { href: methodPath, label: copy.sidebarMethod, icon: BookOpen },
    { href: '/sll/recursos', label: copy.sidebarResources, icon: Wrench },
    { href: '/sll/cursos', label: copy.sidebarCourses, icon: GraduationCap },
    { href: '/perfil#suporte', label: 'Suporte', icon: Headset, exact: true },
    { href: MENTORSHIP_PATH, label: MENTORSHIP_TITLE, icon: Video },
  ];

  if (hasZeCourse) {
    learning.push({ href: '/ze-mauro', label: 'Ir para o curso do Zé Mauro', icon: GraduationCap });
  }

  const section = sllSidebarSection(pathname, stages);
  const destinations = [...stages, ...operation, ...learning];
  const current =
    destinations.find((item) => item.href === section) ??
    destinations.find((item) => !item.exact && section.startsWith(`${item.href}/`));
  const groupLabelClass = 'px-2.5 text-sm font-semibold tracking-wide text-muted-foreground';

  const navigation = (
    <nav aria-label="Seções do SLL" className="flex flex-col gap-4">
      <div>
        <p className={groupLabelClass}>Minha operação</p>
        <ul className="mt-1 space-y-0.5">
          {operation.map((item) => (
            <li key={item.href}>
              <SidebarLink item={item} current={current?.href === item.href} pathname={pathname} />
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className={cn(groupLabelClass, 'flex items-center gap-3')}>
          Aprender
          <span
            aria-hidden="true"
            className="min-w-0 flex-1 border-t border-border/75 forced-colors:border-[CanvasText]"
          />
        </p>
        <ul className="mt-1 space-y-0.5">
          {learning.map((item) =>
            item.href === methodPath ? (
              <MethodNavigationItem
                key={`method-${pathname}`}
                item={item}
                stages={stages}
                currentHref={current?.href}
                pathname={pathname}
              />
            ) : (
              <li key={item.href}>
                <SidebarLink
                  item={item}
                  current={current?.href === item.href}
                  pathname={pathname}
                />
              </li>
            ),
          )}
        </ul>
      </div>
    </nav>
  );

  if (variant === 'rail') {
    return navigation;
  }

  return (
    <details
      key={pathname}
      className="group rounded-card bg-card p-4 shadow-card forced-colors:border forced-colors:border-[CanvasText]"
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 rounded-xl px-2.5 py-1 text-body font-semibold text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
        <BookOpen aria-hidden="true" className="size-5 shrink-0 text-link" />
        <span className="flex min-w-0 flex-1 flex-col">
          Seções do SLL
          {current ? (
            <span className="text-sm font-normal text-muted-foreground">{current.label}</span>
          ) : null}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-5 shrink-0 group-open:rotate-180 motion-safe:transition-transform"
        />
      </summary>
      <div className="mt-2 border-t border-border pt-3 forced-colors:border-[CanvasText]">
        {navigation}
      </div>
    </details>
  );
}
