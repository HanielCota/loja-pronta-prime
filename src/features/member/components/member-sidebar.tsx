import { GraduationCap, House, LayoutDashboard, MessagesSquare, Store } from 'lucide-react';
import Link from 'next/link';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { PRODUCTS } from '@/features/products/catalog';
import { cn } from '@/lib/utils';
import { CourseSectionDisclosure } from './course-section-disclosure';

type MemberSection = 'areas' | 'store' | 'community';

export function MemberSidebar({
  current,
  hasStore,
  course,
  canModerate,
}: {
  current: MemberSection;
  hasStore?: boolean;
  course?: { path: string; name: string } | undefined;
  canModerate?: boolean | undefined;
}) {
  const links = [
    ...(course?.path === PRODUCTS.sll.path
      ? []
      : [{ href: '/menu', label: 'Suas áreas', Icon: House, key: 'areas' }]),
    ...(hasStore
      ? [{ href: PRODUCTS['loja-pronta'].path, label: 'Loja Pronta', Icon: Store, key: 'store' }]
      : []),
    ...(course
      ? [{ href: course.path, label: course.name, Icon: GraduationCap, key: 'course' }]
      : []),
    { href: COMMUNITY_PATH, label: COMMUNITY_TITLE, Icon: MessagesSquare, key: 'community' },
    ...(canModerate
      ? [{ href: '/admin', label: 'Painel administrativo', Icon: LayoutDashboard, key: 'admin' }]
      : []),
  ];
  const currentLabel = links.find((link) => link.key === current)?.label;
  const navigation = (
    <nav aria-label="Menu de membros">
      <ul className="space-y-1">
        {links.map(({ href, label, Icon, key }) => (
          <li key={key}>
            <Link
              href={href}
              prefetch={key === 'community' ? false : null}
              aria-current={
                key === current ? (key === 'community' ? 'page' : 'location') : undefined
              }
              className={cn(
                'relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm wrap-anywhere outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                key === current
                  ? 'bg-primary-soft font-semibold text-link before:absolute before:inset-y-1.5 before:start-0 before:w-1 before:rounded-e-full before:bg-link forced-colors:before:bg-[Highlight]'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              <span className="min-w-0">{label}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );

  return (
    <aside aria-label="Navegação lateral" className="min-w-0 self-start lg:sticky lg:top-24">
      <div className="hidden rounded-card bg-card p-3 shadow-card lg:block forced-colors:border forced-colors:border-[CanvasText]">
        {navigation}
      </div>
      <div className="lg:hidden">
        <CourseSectionDisclosure label="Menu de membros" current={currentLabel}>
          {navigation}
        </CourseSectionDisclosure>
      </div>
    </aside>
  );
}
