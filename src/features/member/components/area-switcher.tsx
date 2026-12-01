'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { GraduationCapIcon, StoreIcon } from 'lucide-react';
import Link from 'next/link';
import type { ProductId } from '@/config/products';
import { PRODUCTS } from '@/features/products/catalog';

type CourseArea = { href: string; label: string };

const defaultCourseArea: CourseArea = { href: PRODUCTS.sll.path, label: PRODUCTS.sll.name };
const PreferredCourseAreaContext = createContext(defaultCourseArea);

export function PreferredCourseArea({
  course,
  children,
}: {
  course: CourseArea;
  children: ReactNode;
}) {
  return <PreferredCourseAreaContext value={course}>{children}</PreferredCourseAreaContext>;
}

export function AreaSwitcher({
  current,
  courseArea,
}: {
  current: ProductId;
  courseArea?: CourseArea | undefined;
}) {
  const preferredCourse = useContext(PreferredCourseAreaContext);
  const store = PRODUCTS['loja-pronta'];
  const destinations = [
    { id: 'loja-pronta', href: store.path, label: store.name, Icon: StoreIcon },
    { id: 'sll', ...(courseArea ?? preferredCourse), Icon: GraduationCapIcon },
  ];

  return (
    <nav aria-label="Suas áreas" className="max-w-full min-w-0 self-start">
      <ul className="inline-flex max-w-full flex-wrap gap-1 rounded-full bg-segment p-1 forced-colors:outline forced-colors:outline-[CanvasText]">
        {destinations.map(({ id, href, label, Icon }) => (
          <li key={id} className="max-w-full min-w-0">
            <Link
              href={href}
              aria-current={id === current ? 'true' : undefined}
              className="flex min-h-11 items-center gap-2 rounded-full border border-transparent px-4 text-body font-semibold wrap-anywhere text-muted-foreground outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-[current=true]:bg-segment-thumb aria-[current=true]:text-foreground aria-[current=true]:shadow-sm forced-colors:aria-[current=true]:border-[Highlight]"
            >
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
