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
import { SllProgress } from '@/features/sll/components/sll-progress';
import { cn } from '@/lib/utils';
import { formatDuration } from '@/features/sll/duration';
import { getParam, type SearchParams } from '@/lib/search-params';
import { ZeCourseModules } from '@/features/ze-mauro/components/course-modules';
import { getZeComplementaryCatalog } from '@/features/ze-mauro/server/catalog';
import { zeLessonVideo } from '@/features/ze-mauro/course';
import { hasSllNewArea } from '@/features/sll/server/new-area';
import { SllNewCourses } from '@/features/sll/sll-new-courses';

export const metadata: Metadata = { title: 'Cursos complementares · SLL' };

type CourseCatalogEntry = {
  course: Awaited<ReturnType<typeof getSllPublishedTracks>>[number];
  lessonCount: number;
  completedCount: number;
  minutes: number;
};

const courseGridClass = 'grid gap-4 @xl:grid-cols-2 @4xl:grid-cols-3';
const courseCoverClass = 'aspect-video w-full shrink-0 rounded-card';

const originalCourseArt: Partial<Record<string, { label: string; color: string }>> = {
  'shopee-ads-completo': { label: 'Shopee Ads', color: 'bg-course-ads' },
  'afiliados-do-vendedor': { label: 'Afiliados', color: 'bg-course-affiliates' },
  'mentalidade-blindada': { label: 'Mentalidade', color: 'bg-course-mindset' },
};

/** "1 aula · 12 min", "11 aulas · 2 h 47 min", "8 aulas". Sem aula publicada, nada: o cartão já diz "Aulas em breve". */
function lessonSummary(lessonCount: number, minutes: number) {
  if (!lessonCount) return null;
  const duration = formatDuration(minutes);
  return `${lessonCount} ${lessonCount === 1 ? 'aula' : 'aulas'}${duration ? ` · ${duration}` : ''}`;
}

export default async function ComplementaryCoursesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const platform = getParam((await searchParams).plataforma);
  const [{ products }, copy, { platforms, stage: platformStage, completed }, newArea] =
    await Promise.all([
      requireProduct('sll'),
      getSllCopy(),
      getZeComplementaryCatalog(platform),
      hasSllNewArea(),
    ]);
  // Área nova: a lista do roteiro (Shopee primeiro) e, nas plataformas, só as aulas prontas.
  if (newArea && !platformStage) return <SllNewCourses />;
  const stage =
    newArea && platformStage
      ? {
          ...platformStage,
          modules: platformStage.modules
            .map((module) => ({
              ...module,
              lessons: module.lessons.filter((lesson) => zeLessonVideo(lesson.blocks)),
            }))
            .filter((module) => module.lessons.length > 0),
        }
      : platformStage;

  return (
    <SllPage
      hasChoice={products.length > 1}
      title={copy.coursesTitle}
      intro={copy.coursesIntro}
      backLink={{ href: '/sll', label: 'Voltar' }}
    >
      <SllPlatforms
        showUpcoming={false}
        courseNavigation={{ platforms, current: stage?.slug ?? 'shopee' }}
      />
      {stage ? (
        <section className="flex flex-col gap-4" aria-labelledby="platform-course-title">
          <h2 id="platform-course-title" className="text-headline font-bold text-foreground">
            {stage.title}
          </h2>
          <ZeCourseModules modules={stage.modules} completed={completed} fromCatalog />
        </section>
      ) : (
        <ShopeeCatalog copy={copy} />
      )}
    </SllPage>
  );
}

async function ShopeeCatalog({ copy }: { copy: Awaited<ReturnType<typeof getSllCopy>> }) {
  const [courses, hasMethod] = await Promise.all([
    getSllPublishedTracks('complementary_course'),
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
  // O destaque já aparece em cima: repetir o mesmo cartão na biblioteca parecia um erro.
  const library = featured ? catalog.filter((entry) => entry !== featured) : catalog;

  return (
    <>
      {catalog.length && hasMethod ? (
        <div className="flex flex-wrap items-center gap-4 rounded-card border border-border/60 p-5 forced-colors:border-[CanvasText]">
          <Lightbulb aria-hidden="true" className="size-6 shrink-0 text-link" />
          <div className="min-w-0 flex-1 basis-56">
            <p className="text-body font-bold">Cursos são aprofundamentos opcionais</p>
            <p className="text-body text-muted-foreground">
              Termine a primeira etapa do Método para colocar sua loja no ar.
            </p>
          </div>
          <Button asChild variant="link" size="inline" className="w-fit whitespace-normal">
            <Link href="/sll/metodo">
              Voltar ao Método <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        </div>
      ) : null}
      {catalog.length ? (
        <div className="flex flex-col gap-8">
          {featured ? (
            <section aria-labelledby="featured-course-title" className="@container">
              <h2
                id="featured-course-title"
                className="mb-4 text-headline font-bold text-foreground"
              >
                {copy.coursesFeaturedTitle}
              </h2>
              <div className={courseGridClass}>
                <CourseCard entry={featured} featured />
              </div>
            </section>
          ) : null}
          {library.length ? (
            <section aria-labelledby="all-courses-title" className="@container">
              <div className="mb-4">
                <h2 id="all-courses-title" className="text-headline font-bold text-foreground">
                  {copy.coursesLibraryTitle}
                </h2>
                <p className="text-body text-muted-foreground">
                  {library.length} {library.length === 1 ? 'curso' : 'cursos'}
                </p>
              </div>
              <ul className={cn(courseGridClass, 'max-w-4xl')}>
                {library.map((entry) => (
                  <li className="flex min-w-0 flex-col" key={entry.course.id}>
                    <CourseCard entry={entry} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      ) : (
        <section className={panelCard}>
          <p className="text-body text-muted-foreground">
            Ainda não há cursos complementares publicados.
          </p>
        </section>
      )}
    </>
  );
}

function CourseCard({
  entry: { course, lessonCount, completedCount, minutes },
  featured = false,
}: {
  entry: CourseCatalogEntry;
  featured?: boolean;
}) {
  const art = Object.hasOwn(originalCourseArt, course.slug)
    ? originalCourseArt[course.slug]
    : undefined;
  const cover = course.coverStorageKey
    ? courseCoverSrc(course.id, course.coverStorageKey)
    : art && `/brand/sll/${course.slug}.webp`;

  return (
    <article className={cn(panelCard, 'relative min-w-0 flex-1 gap-0 p-0 sm:p-0')}>
      {cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          alt={course.coverAlt ?? ''}
          className={cn(courseCoverClass, 'object-cover')}
          width={1280}
          height={720}
          loading={featured ? undefined : 'lazy'}
          src={cover}
        />
      ) : (
        <div
          aria-hidden="true"
          className={cn(courseCoverClass, 'grid place-items-center bg-muted')}
        >
          <BookOpen className="size-6 text-muted-foreground" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-5">
        {art || featured ? (
          <div className="flex flex-wrap items-center gap-3 text-sm font-semibold uppercase">
            {art ? (
              <span className={cn('rounded-full px-2.5 py-0.5 text-banner-ink', art.color)}>
                {art.label}
              </span>
            ) : null}
            {featured ? <span className="text-link">Destaque</span> : null}
          </div>
        ) : null}
        <h3
          className={cn(
            'text-body font-bold text-balance wrap-anywhere text-foreground',
            featured && 'text-headline',
          )}
        >
          {lessonCount ? (
            <Link
              href={`/sll/cursos/${course.slug}`}
              className="inline-flex min-h-11 items-center after:absolute after:inset-0 after:rounded-card hover:underline focus-visible:after:outline-2 focus-visible:after:outline-ring"
            >
              {course.title}
            </Link>
          ) : (
            course.title
          )}
        </h3>
        {course.description ? (
          <p className="text-body wrap-anywhere text-muted-foreground">{course.description}</p>
        ) : null}
        {lessonCount ? (
          <div className="mt-auto flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{lessonSummary(lessonCount, minutes)}</p>
            {completedCount > 0 ? (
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
            ) : null}
          </div>
        ) : (
          <p className="mt-auto text-body text-muted-foreground">Aulas em breve</p>
        )}
      </div>
    </article>
  );
}
