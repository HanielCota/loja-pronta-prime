import type { Metadata } from 'next';
import { ArrowUpRight, CalendarDays, CirclePlay, ExternalLink, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { hasAdminRole } from '@/features/admin/access';
import {
  CenteredMemberPage,
  panelCard,
  statusBadge,
} from '@/features/member/components/area-shell';
import {
  readProductAccess,
  requireProduct,
  requireStudent,
} from '@/features/products/server/access';
import { hasMentorshipPurchase } from '@/features/hotmart/server/mentorship-purchase';
import {
  MENTORSHIP_LESSONS,
  MENTORSHIP_PATH,
  MENTORSHIP_TITLE,
  mentorshipLiveDate,
  mentorshipMaterialUrl,
  mentorshipRecordingDate,
  type MentorshipMaterial,
} from '@/features/sll/mentorship';
import { getMentorshipLessons, getMentorshipSchedule } from '@/features/sll/server/mentorship';
import { SllRowIcon } from '@/features/sll/components/sll-grouped-list';
import { cn } from '@/lib/utils';
import { SllPage } from '@/features/sll/sll-area-shell';

export const metadata: Metadata = { title: `${MENTORSHIP_TITLE} · SLL` };

function VideoLink({ href, label, title }: { href: string; label: string; title: string }) {
  return (
    <Button
      asChild
      variant="soft"
      size="inline"
      className="w-fit max-w-full self-start px-4 whitespace-normal"
    >
      <a href={href} target="_blank" rel="noreferrer">
        {label}
        <ArrowUpRight aria-hidden="true" />
        <span className="sr-only"> · {title} (abre em outra aba)</span>
      </a>
    </Button>
  );
}

function LessonMaterials({ title, materials }: { title: string; materials: MentorshipMaterial[] }) {
  if (!materials.length) return null;
  return (
    <ul className="flex w-full flex-col gap-1" aria-label={`Materiais · ${title}`}>
      {materials.map((material) => {
        const url = mentorshipMaterialUrl(material.value);
        return (
          <li key={`${material.label}:${material.value}`} className="text-body wrap-anywhere">
            {url ? (
              <a
                className="inline-flex min-h-11 items-center gap-2 font-medium text-link underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&_svg]:shrink-0"
                href={url}
                rel="noreferrer"
                target="_blank"
              >
                <ExternalLink aria-hidden="true" className="size-5" />
                {material.label}
                <span className="sr-only"> (abre em outra aba)</span>
              </a>
            ) : (
              <>
                <span className="text-muted-foreground">{material.label}: </span>
                <span className="font-medium select-all">{material.value}</span>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default async function MentorshipPage() {
  const { session, products } = await requireStudent(MENTORSHIP_PATH);
  const adminPreview = !session.session.impersonatedBy && hasAdminRole(session.user.role);
  const [sllAccess, mentorshipAccess] = await Promise.all([
    readProductAccess('sll'),
    adminPreview || hasMentorshipPurchase(session.user.id),
  ]);

  if (!mentorshipAccess) {
    await requireProduct('sll', MENTORSHIP_PATH);

    return (
      <SllPage
        hasChoice={products.length > 1}
        title={MENTORSHIP_TITLE}
        backLink={{ href: '/sll', label: 'Voltar ao painel' }}
      >
        <div className={panelCard}>
          <p className="text-body">
            As aulas e as lives são exclusivas de quem comprou a mentoria.
          </p>
        </div>
      </SllPage>
    );
  }

  const [lessons, { upcoming, recordings }] = await Promise.all([
    getMentorshipLessons(),
    getMentorshipSchedule(),
  ]);

  const content = (
    <SllPage
      hasChoice={products.length > 1}
      title={MENTORSHIP_TITLE}
      backLink={sllAccess ? { href: '/sll', label: 'Voltar ao painel' } : undefined}
    >
      <div className="@container">
        <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section
            className={cn(panelCard, 'min-w-0 gap-3 p-5 sm:p-6')}
            aria-labelledby="mentorship-lessons"
          >
            <div className="flex min-w-0 items-center gap-3 border-b border-border pb-3 forced-colors:border-[CanvasText]">
              <SllRowIcon>
                <CirclePlay />
              </SllRowIcon>
              <h2 id="mentorship-lessons" className="text-headline font-semibold text-balance">
                Aulas gravadas
              </h2>
            </div>
            <ol className="divide-y divide-border">
              {MENTORSHIP_LESSONS.map((defaultTitle, slot) => {
                const lesson = lessons.find((entry) => entry.slot === slot);
                const title = lesson?.title ?? defaultTitle;
                return (
                  <li
                    key={defaultTitle}
                    className="flex flex-wrap items-center justify-between gap-2 py-3"
                  >
                    <span className="text-body font-medium wrap-anywhere">{title}</span>
                    {lesson?.videoUrl ? (
                      <VideoLink href={lesson.videoUrl} label="Assistir aula" title={title} />
                    ) : (
                      <span className={statusBadge}>Em breve</span>
                    )}
                    <LessonMaterials title={title} materials={lesson?.materials ?? []} />
                  </li>
                );
              })}
            </ol>
          </section>

          <div className="grid min-w-0 gap-4">
            <section
              className={cn(panelCard, 'min-w-0 gap-3 p-5 sm:p-6')}
              aria-labelledby="mentorship-calendar"
            >
              <div className="flex min-w-0 items-center gap-3 border-b border-border pb-3 forced-colors:border-[CanvasText]">
                <SllRowIcon>
                  <CalendarDays />
                </SllRowIcon>
                <h2 id="mentorship-calendar" className="text-headline font-semibold text-balance">
                  Calendário das lives
                </h2>
              </div>
              {upcoming.length ? (
                <>
                  <p className="text-sm text-muted-foreground">Horário de Brasília</p>
                  <ol className="divide-y divide-border">
                    {upcoming.map((live) => (
                      <li key={live.id} className="flex flex-col gap-2 py-3">
                        <h3 className="text-body font-semibold wrap-anywhere">{live.title}</h3>
                        <time
                          dateTime={live.startsAt.toISOString()}
                          className="text-sm text-muted-foreground"
                        >
                          {mentorshipLiveDate.format(live.startsAt)}
                        </time>
                        {live.liveUrl ? (
                          <VideoLink
                            href={live.liveUrl}
                            label="Abrir live no YouTube"
                            title={live.title}
                          />
                        ) : null}
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <p className="text-body text-muted-foreground">Novas datas em breve.</p>
              )}
            </section>

            <section
              className={cn(panelCard, 'min-w-0 gap-3 p-5 sm:p-6')}
              aria-labelledby="mentorship-recordings"
            >
              <div className="flex min-w-0 items-center gap-3 border-b border-border pb-3 forced-colors:border-[CanvasText]">
                <SllRowIcon>
                  <Video />
                </SllRowIcon>
                <h2 id="mentorship-recordings" className="text-headline font-semibold text-balance">
                  Gravações das lives
                </h2>
              </div>
              {recordings.length ? (
                <ol className="divide-y divide-border">
                  {recordings.map((live) => (
                    <li key={live.id} className="flex flex-col gap-2 py-3">
                      <h3 className="text-body font-semibold wrap-anywhere">{live.title}</h3>
                      <time
                        dateTime={live.startsAt.toISOString()}
                        className="text-sm text-muted-foreground"
                      >
                        {mentorshipRecordingDate.format(live.startsAt)}
                      </time>
                      {live.recordingUrl ? (
                        <VideoLink
                          href={live.recordingUrl}
                          label="Ver gravação"
                          title={live.title}
                        />
                      ) : (
                        <p className="text-sm text-muted-foreground">Gravação em breve.</p>
                      )}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-body text-muted-foreground">Gravações em breve.</p>
              )}
            </section>
          </div>
        </div>
      </div>
    </SllPage>
  );

  return sllAccess ? (
    content
  ) : (
    <CenteredMemberPage account={session.user} wide>
      {content}
    </CenteredMemberPage>
  );
}
