import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CirclePlay,
  LockKeyhole,
  Video,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CenteredMemberPage,
  panelCard,
  statusBadge,
} from '@/features/member/components/area-shell';
import { requireProduct } from '@/features/products/server/access';
import {
  MENTORSHIP_LESSONS,
  MENTORSHIP_PATH,
  MENTORSHIP_TITLE,
  mentorshipLiveDate,
  mentorshipRecordingDate,
  mentorshipVideoPath,
} from '@/features/sll/mentorship';
import {
  getMentorshipAccess,
  getMentorshipLessons,
  getMentorshipSchedule,
} from '@/features/sll/server/mentorship';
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

function WatchLink({ href, label, title }: { href: string; label: string; title: string }) {
  return (
    <Button
      asChild
      variant="soft"
      size="inline"
      className="w-fit max-w-full self-start px-4 whitespace-normal"
    >
      <Link href={href}>
        {label}
        <ArrowRight aria-hidden="true" />
        <span className="sr-only"> · {title}</span>
      </Link>
    </Button>
  );
}

export default async function MentorshipPage() {
  const { session, products, sllAccess, hasResources, mentorshipAccess } =
    await getMentorshipAccess(MENTORSHIP_PATH);

  if (!mentorshipAccess) {
    await requireProduct('sll', MENTORSHIP_PATH);

    return (
      <SllPage
        hasChoice={products.length > 1}
        title={MENTORSHIP_TITLE}
        backLink={{ href: '/sll', label: 'Voltar ao painel' }}
      >
        {/* Sem a compra, a tela era só uma frase solta: agora diz o que falta e oferece um caminho. */}
        <div className={cn(panelCard, 'items-start gap-3 p-5 sm:p-6')}>
          <SllRowIcon tone="muted">
            <LockKeyhole />
          </SllRowIcon>
          <h2 className="text-body font-semibold">A mentoria não faz parte do seu acesso</h2>
          <p className="text-body text-pretty text-muted-foreground">
            As aulas e as lives são exclusivas de quem comprou a mentoria. Enquanto isso, siga o
            Método SLL: ele já leva sua loja do zero às vendas.
          </p>
          <Button asChild className="w-fit max-w-full whitespace-normal">
            <Link href="/sll/metodo">
              Ir para o Método SLL
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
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
      {hasResources ? (
        <Button asChild variant="soft" size="inline" className="w-fit">
          <Link href="/sll/recursos?origem=mentoria">
            Acessar recursos <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      ) : null}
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
              {Array.from(MENTORSHIP_LESSONS, ([slot, defaultTitle]) => {
                const lesson = lessons.find((entry) => entry.slot === slot);
                const title = lesson?.title ?? defaultTitle;
                return (
                  <li key={slot} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <span className="text-body font-medium wrap-anywhere">{title}</span>
                    {lesson?.videoUrl ? (
                      <WatchLink
                        href={mentorshipVideoPath('aula', slot)}
                        label="Assistir aula"
                        title={title}
                      />
                    ) : (
                      <span className={statusBadge}>Em breve</span>
                    )}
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
                        <WatchLink
                          href={mentorshipVideoPath('gravacao', live.id)}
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
