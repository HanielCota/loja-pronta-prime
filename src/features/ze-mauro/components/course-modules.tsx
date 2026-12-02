import type { ComponentProps } from 'react';
import { panelCard } from '@/features/member/components/area-shell';
import { ZeLessonList } from './lesson-list';

type CourseModule = {
  id: string;
  anchor?: string;
  title: string;
  lessons: ComponentProps<typeof ZeLessonList>['lessons'];
};

export function ZeCourseModules({
  modules,
  completed,
  fromCatalog = false,
}: {
  modules: CourseModule[];
  completed: Set<string>;
  fromCatalog?: boolean;
}) {
  return modules.map((module) => (
    <section
      key={module.id}
      id={module.anchor}
      className={`${panelCard} scroll-mt-6 gap-4`}
      aria-labelledby={`heading-${module.id}`}
    >
      <h3 id={`heading-${module.id}`} className="text-body font-semibold">
        {module.title}
      </h3>
      <ZeLessonList lessons={module.lessons} completed={completed} fromCatalog={fromCatalog} />
    </section>
  ));
}
