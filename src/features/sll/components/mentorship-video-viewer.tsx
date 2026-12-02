import Link from 'next/link';
import { ArrowLeft, ArrowRight, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  mentorshipMaterialUrl,
  mentorshipRecordingDate,
  youtubeVideoId,
  type MentorshipMaterial,
} from '../mentorship';
import { pandaVideoId } from '../panda-video';
import { SllLessonHeading } from './sll-lesson-heading';
import {
  SllLessonLayout,
  lessonContentClass,
  lessonMaterialsClass,
  lessonSequenceClass,
} from './sll-lesson-layout';
import { SllLessonVideo } from './sll-lesson-video';

const VIDEO_SEQUENCE_LABELS = {
  aula: { title: 'Aulas gravadas', previous: 'Aula anterior', next: 'Próxima aula' },
  gravacao: {
    title: 'Gravações das lives',
    previous: 'Gravação anterior',
    next: 'Próxima gravação',
  },
} as const;

export type MentorshipVideoEntry = {
  href: string;
  title: string;
  url: string;
  startsAt?: Date;
  materials?: readonly MentorshipMaterial[];
};

function videoData(url: string): Record<string, unknown> {
  const pandaId = pandaVideoId(url);
  if (pandaId !== null) {
    return { provider: 'pandavideo', videoId: pandaId };
  }

  return { provider: 'youtube', videoId: youtubeVideoId(url) };
}

function MentorshipMaterials({ materials }: { materials: readonly MentorshipMaterial[] }) {
  if (materials.length === 0) {
    return null;
  }

  return (
    <section className={lessonMaterialsClass} aria-labelledby="mentorship-materials">
      <h2 id="mentorship-materials" className="text-headline font-semibold">
        Materiais e recursos
      </h2>
      <ul className="flex min-w-0 flex-col gap-2">
        {materials.map(({ label, value }) => {
          const url = mentorshipMaterialUrl(value);
          return (
            <li key={label + ':' + value} className="text-body wrap-anywhere">
              {url !== null && (
                <a
                  className="inline-flex min-h-11 items-center gap-2 font-medium text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:shrink-0"
                  href={url}
                  rel="noreferrer"
                  target="_blank"
                >
                  <ExternalLink aria-hidden="true" className="size-5" />
                  {label}
                  <span className="sr-only"> (abre em outra aba)</span>
                </a>
              )}
              {url === null && (
                <>
                  <span className="text-muted-foreground">{label}: </span>
                  <span className="font-medium select-all">{value}</span>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function MentorshipVideoViewer({
  current,
  entries,
  kind,
}: {
  current: MentorshipVideoEntry;
  entries: readonly MentorshipVideoEntry[];
  kind: keyof typeof VIDEO_SEQUENCE_LABELS;
}) {
  const index = entries.indexOf(current);
  const previous = entries[index - 1];
  const next = entries[index + 1];
  const labels = VIDEO_SEQUENCE_LABELS[kind];

  return (
    <SllLessonLayout>
      <section className={lessonContentClass} aria-labelledby="lesson-title">
        <SllLessonVideo title={current.title} data={videoData(current.url)} main />
        <SllLessonHeading title={current.title}>
          {current.startsAt && (
            <time
              dateTime={current.startsAt.toISOString()}
              className="text-sm text-muted-foreground"
            >
              {mentorshipRecordingDate.format(current.startsAt)}
            </time>
          )}
        </SllLessonHeading>
        {(previous || next) && (
          <nav
            className="flex flex-wrap gap-2 border-t border-border pt-4"
            aria-label="Navegação da aula"
          >
            {previous && (
              <Button asChild variant="ghost" size="inline" className="px-3">
                <Link href={previous.href}>
                  <ArrowLeft aria-hidden="true" />
                  {labels.previous}
                </Link>
              </Button>
            )}
            {next && (
              <Button asChild variant="soft" size="inline" className="px-3">
                <Link href={next.href}>
                  {labels.next}
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            )}
          </nav>
        )}
      </section>
      <aside className={lessonSequenceClass} aria-label={labels.title}>
        <h2 className="shrink-0 border-b border-border px-1 pb-3 text-body font-semibold">
          {labels.title}
        </h2>
        <ol className="relative flex min-h-0 flex-col gap-1 p-1 @[40rem]:overflow-y-auto">
          {entries.map((entry) => (
            <li key={entry.href}>
              {entry === current && (
                <div
                  aria-current="step"
                  className="relative flex min-h-12 items-center rounded-xl bg-primary-soft px-3 py-2 text-sm font-semibold wrap-anywhere text-link before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-link forced-colors:before:bg-[Highlight]"
                >
                  {entry.title}
                </div>
              )}
              {entry !== current && (
                <Link
                  className="flex min-h-12 items-center rounded-xl px-3 py-2 text-sm wrap-anywhere text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  href={entry.href}
                >
                  {entry.title}
                </Link>
              )}
            </li>
          ))}
        </ol>
      </aside>
      <MentorshipMaterials materials={current.materials ?? []} />
    </SllLessonLayout>
  );
}
