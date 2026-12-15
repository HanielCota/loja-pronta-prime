import { readBlockData } from '@/lib/learning-block-data';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SllLessonHeading } from '@/features/sll/components/sll-lesson-heading';
import {
  SllLessonLayout,
  lessonContentClass,
  lessonMaterialsClass,
  lessonSequenceClass,
} from '@/features/sll/components/sll-lesson-layout';
import { SllLessonVideo } from '@/features/sll/components/sll-lesson-video';
import { isProgressId } from '@/features/sll/progress-rules';
import { isZeComplementaryPlatform, sllCoursePlatformHref } from '@/features/sll/course-platform';
import { ZeCourseShell } from '@/features/ze-mauro/components/course-shell';
import { ZeLessonList } from '@/features/ze-mauro/components/lesson-list';
import { getZeLesson } from '@/features/ze-mauro/server/catalog';
import { setZeLessonCompletion } from '@/features/ze-mauro/server/actions';
import { ZE_PENDING_DESCRIPTION, zeLessonHref, zeLessonVideo } from '@/features/ze-mauro/course';

export const metadata: Metadata = { title: 'Aula · Curso Zé Mauro' };

export default async function ZeLessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ lessonId: string }>;
  searchParams: Promise<{ resultado?: string; origem?: string }>;
}) {
  const { lessonId } = await params;
  if (!isProgressId(lessonId)) notFound();
  const { session, products, course, completed, hasPri, preview, lesson } =
    await getZeLesson(lessonId);
  const modules =
    course?.stages.flatMap((stage) => stage.modules.map((module) => ({ stage, module }))) ?? [];
  const location = modules.find(({ module }) =>
    module.lessons.some((item) => item.id === lessonId),
  );
  if (!course || !lesson || !location) notFound();
  const video = zeLessonVideo(lesson.blocks);
  const description =
    video && lesson.description === ZE_PENDING_DESCRIPTION ? null : lesson.description;
  const { resultado, origem } = await searchParams;
  const fromCatalog =
    hasPri && origem === 'cursos' && isZeComplementaryPlatform(location.stage.slug);
  const lessonModules = fromCatalog ? location.stage.modules : modules.map(({ module }) => module);
  const available = lessonModules
    .flatMap(({ lessons }) => lessons)
    .filter((item) => zeLessonVideo(item.blocks));
  const index = available.findIndex((item) => item.id === lessonId);
  const moduleLessons = location.module.lessons;
  const number = moduleLessons.findIndex((item) => item.id === lessonId) + 1;
  const isCompleted = completed.has(lesson.id);
  const previous = index > 0 ? available[index - 1] : undefined;
  const next = index >= 0 ? available[index + 1] : undefined;
  const saved = resultado === 'saved';
  const backHref = fromCatalog
    ? sllCoursePlatformHref(location.stage.slug)
    : `/ze-mauro#${location.module.anchor}`;
  const links = lesson.blocks.flatMap((block) => {
    const data = readBlockData(block.kind, block.data);
    return data?.kind === 'link' && data.url !== undefined && data.url.startsWith('https://')
      ? [{ id: block.id, url: data.url, label: data.label ?? '' }]
      : [];
  });
  return (
    <ZeCourseShell
      account={session.user}
      hasChoice={products.length > 1}
      hasStore={products.includes('loja-pronta')}
      hasPri={hasPri}
      preview={preview}
      stages={modules.map(({ module }) => module)}
      currentModule={location.module}
      product="Curso Zé Mauro"
      title={location.module.title}
      backLink={{ href: backHref, label: 'Voltar às aulas' }}
    >
      <SllLessonLayout>
        <section className={lessonContentClass} aria-labelledby="lesson-title">
          {video === null && (
            <SllLessonHeading
              title={lesson.title}
              label={`Aula ${number} de ${moduleLessons.length}`}
            />
          )}
          <SllLessonVideo title={lesson.title} data={video ?? {}} main />
          {video !== null && (
            <SllLessonHeading
              title={lesson.title}
              label={`Aula ${number} de ${moduleLessons.length}`}
            />
          )}
          {description && (
            <section
              aria-labelledby="lesson-details-title"
              className="flex max-w-[65ch] flex-col gap-2"
            >
              <h2 id="lesson-details-title" className="text-headline font-semibold">
                Sobre a aula
              </h2>
              <p className="text-body text-pretty text-muted-foreground">{description}</p>
            </section>
          )}
          {lesson.blocks
            .filter((block) => block.kind === 'text')
            .map((block) => {
              const data = readBlockData(block.kind, block.data);
              const text = data?.kind === 'text' ? data.text : undefined;
              return typeof text === 'string' ? (
                <p key={block.id} className="text-body whitespace-pre-wrap">
                  {text}
                </p>
              ) : null;
            })}
          <div className="flex flex-wrap items-start gap-3 border-t border-border pt-4 forced-colors:border-[CanvasText]">
            <nav aria-label="Navegação da aula" className="flex min-w-0 flex-wrap gap-2">
              {previous && (
                <Button asChild variant="ghost" size="inline" className="px-3 whitespace-normal">
                  <Link href={zeLessonHref(previous.id, { fromCatalog })}>
                    <ArrowLeft aria-hidden="true" /> Aula anterior
                  </Link>
                </Button>
              )}
              {next && (
                <Button asChild variant="soft" size="inline" className="px-3 whitespace-normal">
                  <Link href={zeLessonHref(next.id, { fromCatalog })}>
                    Próxima aula <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              )}
            </nav>
            {video && preview === false && (
              <form
                action={setZeLessonCompletion}
                className="flex min-w-0 flex-col items-start gap-2 @3xl:ms-auto"
              >
                <input type="hidden" name="lessonId" value={lesson.id} />
                <input type="hidden" name="completed" value={String(isCompleted === false)} />
                {fromCatalog ? <input type="hidden" name="origem" value="cursos" /> : null}
                <Button
                  size="inline"
                  type="submit"
                  className="max-w-full px-4 whitespace-normal"
                  variant={isCompleted ? 'soft' : 'default'}
                >
                  {isCompleted ? 'Desfazer conclusão' : 'Marcar como concluída'}
                </Button>
                <output className="text-sm text-muted-foreground">
                  {saved && 'Seu progresso foi salvo. '}
                  {isCompleted ? 'Aula concluída.' : 'Marque quando terminar de assistir.'}
                </output>
              </form>
            )}
          </div>
        </section>
        <aside className={lessonSequenceClass} aria-label="Aulas deste módulo">
          <h2 className="shrink-0 border-b border-border px-1 pb-3 text-body font-semibold">
            {location.module.title}
          </h2>
          <ZeLessonList
            lessons={moduleLessons}
            completed={completed}
            currentId={lesson.id}
            fromCatalog={fromCatalog}
          />
        </aside>
        {links.length > 0 && (
          <section className={lessonMaterialsClass} aria-labelledby="lesson-links">
            <h2 id="lesson-links" className="text-headline font-semibold">
              Links da aula
            </h2>
            <ul className="flex flex-col gap-1">
              {links.map((link) => (
                <li key={link.id}>
                  <a
                    className="inline-flex min-h-11 items-center gap-2 text-body font-medium wrap-anywhere text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:shrink-0"
                    href={link.url}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <ExternalLink aria-hidden="true" className="size-5" />
                    {link.label || link.url}
                    <span className="sr-only"> (abre em outra aba)</span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}
      </SllLessonLayout>
    </ZeCourseShell>
  );
}
