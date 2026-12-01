import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { panelCard } from '@/features/member/components/area-shell';
import { SllLessonVideo } from '@/features/sll/components/sll-lesson-video';
import { isProgressId } from '@/features/sll/progress-rules';
import { ZeCourseShell } from '@/features/ze-mauro/components/course-shell';
import { ZeLessonList } from '@/features/ze-mauro/components/lesson-list';
import { getZeLesson } from '@/features/ze-mauro/server/catalog';
import { setZeLessonCompletion } from '@/features/ze-mauro/server/actions';
import { ZE_PENDING_DESCRIPTION, zeLessonVideo } from '@/features/ze-mauro/course';

export const metadata: Metadata = { title: 'Aula · Curso Zé Mauro' };

export default async function ZeLessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ lessonId: string }>;
  searchParams: Promise<{ resultado?: string }>;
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
  const available = modules
    .flatMap(({ module }) => module.lessons)
    .filter((item) => zeLessonVideo(item.blocks));
  const index = available.findIndex((item) => item.id === lessonId);
  const previous = index > 0 ? available[index - 1] : undefined;
  const next = index >= 0 ? available[index + 1] : undefined;
  const saved = (await searchParams).resultado === 'saved';
  const links = lesson.blocks.flatMap((block) => {
    const data = block.data as { url?: unknown; label?: unknown };
    return block.kind === 'link' && typeof data.url === 'string' && data.url.startsWith('https://')
      ? [{ id: block.id, url: data.url, label: typeof data.label === 'string' ? data.label : '' }]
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
      title={lesson.title}
      intro={location.module.title}
      backLink={{ href: `/ze-mauro#${location.module.anchor}`, label: 'Voltar às aulas' }}
    >
      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section className={`${panelCard} min-w-0 gap-5`} aria-label="Conteúdo da aula">
          <SllLessonVideo title={lesson.title} data={video ?? {}} main />
          {description ? (
            <p className="text-body text-pretty text-muted-foreground">{description}</p>
          ) : null}
          {lesson.blocks
            .filter((block) => block.kind === 'text')
            .map((block) => {
              const text = (block.data as { text?: unknown }).text;
              return typeof text === 'string' ? (
                <p key={block.id} className="text-body whitespace-pre-wrap">
                  {text}
                </p>
              ) : null;
            })}
          {links.length ? (
            <section className="flex flex-col gap-2" aria-labelledby="lesson-links">
              <h2 id="lesson-links" className="text-body font-semibold">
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
          ) : null}
          {video && !preview ? (
            <form action={setZeLessonCompletion} className="flex flex-col gap-3">
              <input type="hidden" name="lessonId" value={lesson.id} />
              <input
                type="hidden"
                name="completed"
                value={completed.has(lesson.id) ? 'false' : 'true'}
              />
              <Button type="submit" variant={completed.has(lesson.id) ? 'soft' : 'default'}>
                {completed.has(lesson.id) ? 'Desfazer conclusão' : 'Marcar como concluída'}
              </Button>
              <output className="text-sm text-muted-foreground">
                {saved ? 'Seu progresso foi salvo. ' : ''}
                {completed.has(lesson.id)
                  ? 'Aula concluída.'
                  : 'Marque quando terminar de assistir.'}
              </output>
            </form>
          ) : null}
          <nav aria-label="Navegar entre aulas" className="flex flex-wrap justify-between gap-3">
            {previous ? (
              <Button asChild variant="ghost" size="inline">
                <Link href={`/ze-mauro/aula/${previous.id}`}>
                  <ArrowLeft aria-hidden="true" />
                  Aula anterior
                </Link>
              </Button>
            ) : null}
            {next ? (
              <Button asChild variant="soft" size="inline">
                <Link href={`/ze-mauro/aula/${next.id}`}>
                  Próxima aula
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
          </nav>
        </section>
        <section
          className={`${panelCard} min-w-0 gap-4 self-start`}
          aria-label="Aulas deste módulo"
        >
          <h2 className="text-body font-semibold">{location.module.title}</h2>
          <ZeLessonList
            lessons={location.module.lessons}
            completed={completed}
            currentId={lesson.id}
          />
        </section>
      </div>
    </ZeCourseShell>
  );
}
