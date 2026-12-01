'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  ChartNoAxesCombined,
  CirclePlay,
  GraduationCap,
  Store,
  Video,
  type LucideIcon,
} from 'lucide-react';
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

  return (
    <Link
      aria-current={current ? (pathname === item.href ? 'page' : 'true') : undefined}
      className={cn(
        itemClass,
        focusClass,
        current || ancestor ? activeItemClass : 'hover:bg-muted',
        !Icon && !current && 'text-muted-foreground',
        className,
      )}
      href={item.href}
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
  resources,
  currentHref,
  pathname,
}: {
  item: Destination;
  stages: Stage[];
  resources: Destination;
  currentHref: string | undefined;
  pathname: string;
}) {
  const inStage = stages.some((stage) => stage.href === currentHref);
  const inMethod = inStage || currentHref === resources.href;
  const [expanded, setExpanded] = useState(currentHref === item.href || inMethod);
  const stagesId = useId();
  const canToggle = useHydrated();

  return (
    <li>
      <div className="relative">
        <SidebarLink
          item={item}
          current={currentHref === item.href}
          pathname={pathname}
          ancestor={inStage}
          className={canToggle ? 'pe-11' : undefined}
        />
        {canToggle ? (
          <button
            type="button"
            aria-label="Etapas do Método SLL"
            aria-expanded={expanded}
            aria-controls={stagesId}
            onClick={() => setExpanded((open) => !open)}
            className={cn(
              'absolute inset-y-0 inset-e-0 m-auto flex size-11 cursor-pointer items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground',
              focusClass,
            )}
          >
            <ChevronDown
              aria-hidden="true"
              className={cn('size-4 motion-safe:transition-transform', expanded && 'rotate-180')}
            />
          </button>
        ) : null}
      </div>
      <ul id={stagesId} hidden={!expanded} className="space-y-0.5">
        {[...stages, resources].map((destination) => (
          <li key={destination.href}>
            <SidebarLink
              item={destination}
              current={currentHref === destination.href}
              pathname={pathname}
              className="bg-transparent ps-8 pe-2"
            />
          </li>
        ))}
      </ul>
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
    { href: '/sll', label: copy.sidebarPanel, icon: ChartNoAxesCombined, exact: true },
    { href: '/sll/minhas-lojas', label: copy.sidebarStores, icon: Store },
  ];
  const method: Destination = { href: methodPath, label: copy.sidebarMethod, icon: GraduationCap };
  const resources: Destination = { href: '/sll/recursos', label: copy.sidebarResources };
  const courses: Destination = {
    href: '/sll/cursos',
    label: copy.sidebarCourses,
    icon: GraduationCap,
  };
  const otherLinks: Destination[] = [
    { href: '/sll/comece-aqui', label: copy.sidebarWelcome, icon: CirclePlay },
    { href: '/sll/plano', label: 'Meu plano', icon: CalendarDays },
    { href: MENTORSHIP_PATH, label: MENTORSHIP_TITLE, icon: Video },
  ];

  if (hasZeCourse) {
    otherLinks.push({
      href: '/ze-mauro',
      label: 'Ir para o curso do Zé Mauro',
      icon: GraduationCap,
    });
  }

  const section = sllSidebarSection(pathname, stages);
  const destinations = [...stages, ...operation, method, resources, courses, ...otherLinks];
  const current =
    destinations.find((item) => item.href === section) ??
    destinations.find((item) => !item.exact && section.startsWith(`${item.href}/`));
  const groupLabelClass =
    'px-2.5 text-sm font-semibold tracking-wider text-muted-foreground uppercase';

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
        <p className={groupLabelClass}>Aprender</p>
        <ul className="mt-1 space-y-0.5">
          <MethodNavigationItem
            key={pathname}
            item={method}
            stages={stages}
            resources={resources}
            currentHref={current?.href}
            pathname={pathname}
          />
          <li>
            <SidebarLink
              item={courses}
              current={current?.href === courses.href}
              pathname={pathname}
            />
          </li>
        </ul>
      </div>
      <ul className="space-y-0.5 border-t border-border pt-2" aria-label="Mais opções">
        {otherLinks.map((item) => (
          <li key={item.href}>
            <SidebarLink item={item} current={current?.href === item.href} pathname={pathname} />
          </li>
        ))}
      </ul>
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
