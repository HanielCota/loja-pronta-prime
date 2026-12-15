'use client';

import { useId, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { SLL_COMMUNITY_PATH } from '@/features/community/model';
import { PRODUCTS } from '@/features/products/catalog';
import { CourseSectionDisclosure } from '@/features/member/components/course-section-disclosure';
import { cn } from '@/lib/utils';
import { MENTORSHIP_PATH } from '../mentorship';
import { SLL_JOURNEY_PATH } from '../journey';

type Destination = {
  href: string;
  label: string;
  exact?: boolean;
  /** Outras páginas que pertencem a esta seção do menu. */
  also?: readonly string[];
};

const focusClass =
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring';
const itemClass =
  'flex min-h-11 items-center rounded-xl py-1.5 ps-2.5 pe-1 text-sm leading-snug wrap-anywhere motion-safe:transition-colors';
const activeItemClass =
  'relative bg-primary-soft font-semibold text-link before:absolute before:inset-y-1 before:start-0 before:w-1 before:rounded-e-full before:bg-link forced-colors:before:bg-[Highlight]';
const groupLabelClass =
  'px-2.5 text-sm font-semibold tracking-wider text-muted-foreground uppercase';

const matches = (pathname: string, href: string, exact = false) =>
  pathname === href || (!exact && pathname.startsWith(`${href}/`));

/**
 * O menu da área nova: itens soltos viram 4 grupos com nome (Sua jornada, Sua loja, Aprender
 * mais, Apoio). A Loja Pronta continua no rodapé, igual a hoje. Sem "Comece aqui": os vídeos
 * dele estão na jornada e na Mentalidade Soberana.
 */
export function SllNewSidebarLinks({
  variant,
  hasZeCourse,
  hasStore,
  hasResources,
}: {
  variant: 'rail' | 'disclosure';
  hasZeCourse: boolean;
  hasStore: boolean;
  hasResources: boolean;
}) {
  const pathname = usePathname();
  const groupId = useId();

  const journey: Destination[] = [
    { href: SLL_JOURNEY_PATH, label: 'Minha jornada', also: ['/sll/comece-aqui', '/sll/metodo'] },
    {
      href: '/sll/plano-de-vendas',
      label: 'Plano de vendas',
      also: ['/sll/plano', '/sll/comparar-categorias', '/sll/anuncios'],
    },
  ];
  const store: Destination[] = [
    { href: '/sll', label: 'Painel', exact: true },
    { href: '/sll/minhas-lojas', label: 'Minhas lojas' },
  ];
  const learning: Destination[] = [
    { href: '/sll/mentalidade', label: 'Mentalidade Soberana' },
    { href: '/sll/biblioteca', label: 'Biblioteca' },
    { href: '/sll/cursos', label: 'Cursos complementares' },
  ];
  if (hasResources) learning.push({ href: '/sll/recursos', label: 'Ferramentas' });
  const support: Destination[] = [
    { href: SLL_COMMUNITY_PATH, label: 'Comunidade', exact: true },
    { href: MENTORSHIP_PATH, label: 'Mentoria ao vivo' },
  ];
  const otherAreas: Destination[] = [];
  if (hasStore) {
    otherAreas.push({ href: PRODUCTS['loja-pronta'].path, label: PRODUCTS['loja-pronta'].name });
  }
  if (hasZeCourse) otherAreas.push({ href: '/ze-mauro', label: 'Curso do Zé Mauro' });

  const all = [...journey, ...store, ...learning, ...support, ...otherAreas];
  const current =
    all.find((item) => matches(pathname, item.href, item.exact)) ??
    all.find((item) => item.also?.some((href) => matches(pathname, href)));

  const links = (items: Destination[]) =>
    items.map((item) => {
      const isCurrent = current?.href === item.href;
      return (
        <li key={item.href}>
          <Link
            aria-current={isCurrent ? (pathname === item.href ? 'page' : 'true') : undefined}
            className={cn(
              itemClass,
              focusClass,
              isCurrent ? activeItemClass : 'text-foreground hover:bg-muted',
            )}
            href={item.href}
            prefetch={item.href === SLL_COMMUNITY_PATH ? false : null}
          >
            <span className="min-w-0">{item.label}</span>
          </Link>
        </li>
      );
    });
  // Cada lista é nomeada pelo título do grupo: o leitor de tela anuncia “Sua jornada, lista”.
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
      {group('journey', 'Sua jornada', links(journey))}
      {group('store', 'Sua loja', links(store))}
      {group('learning', 'Aprender mais', links(learning))}
      {group('support', 'Apoio', links(support))}
      {otherAreas.length ? group('areas', 'Outras áreas', links(otherAreas)) : null}
    </nav>
  );

  if (variant === 'rail') return navigation;

  return (
    <CourseSectionDisclosure key={pathname} label="Seções do SLL" current={current?.label}>
      {navigation}
    </CourseSectionDisclosure>
  );
}
