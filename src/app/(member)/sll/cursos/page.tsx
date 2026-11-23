import { courseCoverSrc } from '@/features/sll/course-cover';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BookOpen, Lightbulb } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { SllPage } from '@/features/sll/sll-area-shell';
import { getSllPublishedTracks, hasSllPublishedTracks } from '@/features/sll/server/catalog';
import { getSllCopy } from '@/features/sll/server/copy';
import { requireProduct } from '@/features/products/server/access';
import { SllPlatforms } from '@/features/sll/components/sll-platforms';
import { SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { SllProgress } from '@/features/sll/components/sll-progress';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/features/sll/duration';

export const metadata: Metadata = { title: 'Cursos complementares · SLL' };

type CourseCatalogEntry = {
  course: Awaited<ReturnType<typeof getSllPublishedTracks>>[number];
  lessonCount: number;
  completedCount: number;
  minutes: number;
};

const courseGridClass = 'grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3';
const courseCoverClass = 'aspect-video w-full shrink-0 rounded-t-card';

/** "1 aula · 12 min", "11 aulas · 2 h 47 min", "8 aulas". Sem aula publicada, nada: o cartão já diz "Aulas em breve". */
function lessonSummary(lessonCount: number, minutes: number) {
  if (!lessonCount) return null;
  const duration = formatDuration(minutes);
  return `${lessonCount} ${lessonCount === 1 ? 'aula' : 'aulas'}${duration ? ` · ${duration}` : ''}`;
}

/** O botão diz em que ponto ela está: abrir, continuar ou revisar. */
function courseActionLabel(completedCount: number, lessonCount: number) {
  if (completedCount === lessonCount) return 'Revisar curso';
  if (completedCount) return 'Continuar curso';
  return 'Abrir curso';
}

export default async function ComplementaryCoursesPage() {
  const [{ products }, courses, copy, hasMethod] = await Promise.all([
    requireProduct('sll'),
    getSllPublishedTracks('complementary_course'),
    getSllCopy(),
    hasSllPublishedTracks('method'),
  ]);
  const catalog: CourseCatalogEntry[] = courses.map((course) => {
    const lessons = course.stages.flatMap((stage) =>
      stage.modules.flatMap((module) => module.lessons),
    );
    const minutes = lessons.reduce((total, lesson) => total + (lesson.durationMinutes ?? 0), 0);
    // O cartão e a lista contam todas as aulas publicadas, inclusive as opcionais.
    // O resumo principal da trilha exclui opcionais e não serve para este denominador.
    const completedCount = lessons.filter((lesson) => lesson.completedAt !== null).length;
    return { course, lessonCount: lessons.length, completedCount, minutes };
  });
  const featured = catalog.find(({ course }) => course.featured);

  return (
    <SllPage
      hasChoice={products.length > 1}
      title={copy.coursesTitle}
      intro={copy.coursesIntro}
      backLink={{ href: '/sll', label: 'Voltar ao painel' }}
    >
      <SllPlatforms />
      {catalog.length && hasMethod ? (
        <section
          aria-labelledby="course-method-title"
          className={cn(panelCard, 'gap-4 p-5 sm:p-5 md:flex-row md:items-center')}
        >
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <SllRowIcon>
              <Lightbulb />
            </SllRowIcon>
            <div>
              <h2 id="course-method-title" className="text-body font-semibold text-foreground">
                Primeiro passo para montar sua loja
              </h2>
              <p className="text-body text-pretty text-muted-foreground">
                Se você está começando, faça a primeira etapa do Método SLL.
              </p>
            </div>
          </div>
          <Button asChild variant="soft" className="md:w-fit">
            <Link href="/sll/metodo">
              Voltar ao Método <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </section>
      ) : null}
      {catalog.length ? (
        <div className="flex flex-col gap-6">
          {featured ? (
            <section aria-labelledby="featured-course-title" className="@container">
              <h2
                id="featured-course-title"
                className="mb-4 text-body font-semibold text-foreground"
              >
                {copy.coursesFeaturedTitle}
              </h2>
              <div className={courseGridClass}>
                <CourseCard entry={featured} featured />
              </div>
            </section>
          ) : null}
          <section
            aria-labelledby="all-courses-title"
            className={cn(
              '@container',
              featured && 'border-t border-border pt-4 forced-colors:border-[CanvasText]',
            )}
          >
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="all-courses-title" className="text-body font-semibold text-foreground">
                {copy.coursesLibraryTitle}
              </h2>
              <p className="text-body text-muted-foreground">
                {catalog.length} {catalog.length === 1 ? 'curso' : 'cursos'}
              </p>
            </div>
            <ul className={courseGridClass}>
              {catalog.map((entry) => (
                <li className="flex min-w-0 flex-col" key={entry.course.id}>
                  <CourseCard entry={entry} />
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <section className={panelCard}>
          <p className="text-body text-muted-foreground">
            Os cursos complementares Shopee ainda não estão disponíveis.
          </p>
        </section>
      )}
    </SllPage>
  );
}

function CourseCard({
  entry: { course, lessonCount, completedCount, minutes },
  featured = false,
}: {
  entry: CourseCatalogEntry;
  featured?: boolean;
}) {
  return (
    <article className={cn(panelCard, 'min-w-0 flex-1 p-0 sm:p-0')}>
      {course.coverStorageKey ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={course.coverAlt ?? ''}
          className={cn(courseCoverClass, 'object-cover')}
          width={1280}
          height={720}
          loading={featured ? undefined : 'lazy'}
          src={courseCoverSrc(course.id, course.coverStorageKey)}
        />
      ) : (
        <div className={cn(courseCoverClass, 'grid place-items-center bg-muted p-4')}>
          <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <BookOpen aria-hidden="true" className="size-4 shrink-0" />
            Capa em breve
          </span>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-5">
        <h3 className="text-headline font-semibold text-balance wrap-anywhere text-foreground">
          {course.title}
        </h3>
        {course.description ? (
          <p className="text-body wrap-anywhere text-muted-foreground">{course.description}</p>
        ) : null}
        {lessonCount ? (
          <div className="mt-auto flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{lessonSummary(lessonCount, minutes)}</p>
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">
                {completedCount} de {lessonCount} aulas concluídas
              </p>
              <SllProgress
                label={`Progresso de ${course.title}`}
                completed={completedCount}
                total={lessonCount}
              />
            </div>
            <Button asChild variant={featured ? 'default' : 'soft'}>
              <Link href={`/sll/cursos/${course.slug}`}>
                {courseActionLabel(completedCount, lessonCount)} <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ) : (
          <p className="mt-auto text-body text-muted-foreground">Aulas em breve</p>
        )}
      </div>
    </article>
  );
}
