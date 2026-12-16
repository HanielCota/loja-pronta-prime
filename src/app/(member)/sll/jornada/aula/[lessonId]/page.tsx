import type { Metadata } from 'next';
import Link from 'next/link';
import { after } from 'next/server';
import { notFound, redirect } from 'next/navigation';
import { getVisit } from '@/features/auth/server/session';
import { requireProduct } from '@/features/products/server/access';
import { sllLessonHref } from '@/features/sll/lesson-navigation';
import { hasSllNewArea } from '@/features/sll/server/new-area';
import { recordAuthorizedSllLessonView } from '@/features/sll/server/progress-actions';
import { parseProgressLocation } from '@/features/sll/progress-rules';
import { getSllJourney } from '@/features/sll/server/journey';
import { getSllLessonViewer } from '@/features/sll/server/lesson-viewer';
import { getSllPublishedResources } from '@/features/sll/server/catalog';
import { resourceHref } from '@/features/sll/tools/catalog';
import {
  SLL_JOURNEY_DESCRIPTIONS,
  SLL_JOURNEY_LESSON_TOOLS,
  SLL_JOURNEY_PATH,
  SLL_JOURNEY_TOOL_HINTS,
  approximateJourneyMinutes,
  findSllJourneyPlace,
  formatJourneyMinutes,
  sllJourneyLessonHref,
  type SllJourney,
  type SllJourneyPlace,
} from '@/features/sll/journey';
import {
  FirstOrderCard,
  JourneyLessonList,
  JourneyPageHeader,
  SideCard,
  journeyLinkClass,
} from '@/features/sll/components/sll-journey-parts';
import {
  SllJourneyLesson,
  type SllJourneyLessonActions,
} from '@/features/sll/components/sll-journey-lesson';
import { getParam, type SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Aula · Minha jornada' };

type Tool = { slug: string; title: string; hint: string; href: string | null };

const supportLinkClass = journeyLinkClass;

/** Telas 1, 3, 4 e 5 do roteiro: a aula como hoje, com a coluna que muda conforme o lugar. */
export default async function SllJourneyLessonPage({
  params,
  searchParams,
}: {
  params: Promise<{ lessonId: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const [{ lessonId }, query] = await Promise.all([params, searchParams]);
  const [newArea, { journey }, data] = await Promise.all([
    hasSllNewArea(),
    getSllJourney(),
    getSllLessonViewer(lessonId),
  ]);
  if (!data) notFound();
  const place = findSllJourneyPlace(journey, lessonId);
  // Link salvo com a área nova desligada, ou aula que não está na jornada: abre no player antigo.
  if (!newArea || !place) redirect(sllLessonHref(data.track.kind, data.lesson.id));

  // A aula "Comece por aqui" marca o começo da jornada também sem JavaScript: sem isso, o Painel
  // mandaria a aluna de volta pra cá a cada clique. A equipe em visita não muda o progresso dela.
  if (!journey.started && lessonId === journey.firstLessonId && !(await getVisit())) {
    const { session } = await requireProduct('sll');
    const actor = { userId: session.user.id, sessionId: session.session.id };
    const location = parseProgressLocation(data.track.id, data.lesson.id);
    if (location) {
      after(() =>
        recordAuthorizedSllLessonView(actor, location).catch((error: unknown) => {
          console.error('[sll] Could not record the journey start.', {
            errorKind: error instanceof Error ? error.name : typeof error,
          });
        }),
      );
    }
  }

  const slug = journeyLessonSlug(journey, lessonId);
  const resources = data.hasResources ? await getSllPublishedResources() : [];
  const resourceBySlug = new Map(resources.map((resource) => [resource.slug, resource]));
  const mentora = resourceBySlug.get('mentora-pri');
  const mentoraHref = mentora ? resourceHref(mentora) : null;
  const toolSlugs = [
    ...new Set([
      ...data.resources.flatMap((resource) => ('slug' in resource ? [String(resource.slug)] : [])),
      ...(slug ? (SLL_JOURNEY_LESSON_TOOLS[slug] ?? []) : []),
    ]),
  ]
    // Mentora Pri tem linha própria; Fornecedores (SellBridge) fica escondido até voltar a funcionar.
    .filter((toolSlug) => toolSlug !== 'mentora-pri' && toolSlug !== 'sellbridge');
  const tools: Tool[] = toolSlugs.flatMap((toolSlug) => {
    const resource = resourceBySlug.get(toolSlug);
    if (!resource) return [];
    return [
      {
        slug: toolSlug,
        title: resource.title,
        hint: SLL_JOURNEY_TOOL_HINTS[toolSlug] ?? resource.description ?? '',
        href: resourceHref(resource),
      },
    ];
  });

  const videoBlock = data.blocks.find((block) => block.kind === 'video');
  const description = (slug && SLL_JOURNEY_DESCRIPTIONS[slug]) || data.lesson.description;

  return (
    <>
      <JourneyPageHeader
        crumbs={crumbsFor(place, data.lesson.title)}
        title={data.lesson.title}
        titleId="lesson-title"
      />
      <div className="@container/lesson">
        <div className="grid items-start gap-5 @min-[48rem]/lesson:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
          <SllJourneyLesson
            key={data.lesson.id}
            trackId={data.track.id}
            lessonId={data.lesson.id}
            title={data.lesson.title}
            video={videoBlock?.data ?? null}
            primaryVideoId={videoBlock?.id ?? null}
            blocks={data.blocks}
            positionSeconds={data.lesson.positionSeconds}
            completed={data.lesson.completed}
            description={description}
            actions={actionsFor(place)}
            notice={
              getParam(query.aviso) === 'conclusao'
                ? 'Não foi possível salvar a conclusão da aula. Tente de novo.'
                : undefined
            }
          />
          <div className="flex min-w-0 flex-col gap-5">
            <LessonAside
              journey={journey}
              place={place}
              lessonId={data.lesson.id}
              tools={tools}
              mentoraHref={mentoraHref}
            />
          </div>
        </div>
      </div>
    </>
  );
}

function journeyLessonSlug(journey: SllJourney, lessonId: string) {
  const all = [
    ...journey.steps.flatMap((step) => [...step.lessons, ...step.moment.lessons]),
    ...journey.orderLessons,
    ...(journey.welcomeMessage ? [journey.welcomeMessage] : []),
  ];
  return all.find((lesson) => lesson.id === lessonId)?.slug ?? null;
}

function crumbsFor(place: SllJourneyPlace, title: string) {
  const root = { label: 'Minha jornada', href: SLL_JOURNEY_PATH };
  if (place.kind === 'step') {
    return [
      root,
      { label: `Passo ${place.step.number} · ${place.step.title}` },
      { label: `Aula ${place.number} de ${place.step.lessons.length}` },
    ];
  }
  if (place.kind === 'moment') return [root, { label: 'Momento Soberana' }];
  if (place.kind === 'order') return [root, { label: 'Chegou seu primeiro pedido?' }];
  return [{ label: 'Mentalidade Soberana', href: '/sll/mentalidade' }, { label: title }];
}

function actionsFor(place: SllJourneyPlace): SllJourneyLessonActions {
  if (place.kind === 'step') {
    if (place.isFirst && place.next) {
      return { kind: 'first', next: { id: place.next.id, title: place.next.title } };
    }
    if (place.previous && place.next) {
      return { kind: 'middle', previousId: place.previous.id, nextId: place.next.id };
    }
    return {
      kind: 'end',
      back: place.previous
        ? { href: sllJourneyLessonHref(place.previous.id), label: 'Aula anterior' }
        : { href: SLL_JOURNEY_PATH, label: 'Minha jornada' },
    };
  }
  if (place.kind === 'welcome') {
    return { kind: 'end', back: { href: '/sll/mentalidade', label: 'Mentalidade Soberana' } };
  }
  return { kind: 'end', back: { href: SLL_JOURNEY_PATH, label: 'Minha jornada' } };
}

function StuckCard({ mentoraHref }: { mentoraHref: string | null }) {
  return (
    <SideCard title="Travou em alguma coisa?" titleId="stuck-title">
      <ul className="flex flex-col gap-1 text-sm text-foreground">
        {mentoraHref ? (
          <li>
            <Link href={mentoraHref} className={supportLinkClass}>
              Mentora Pri
            </Link>
            : IA no ChatGPT para tirar dúvidas a qualquer hora
          </li>
        ) : null}
        <li>
          Problema com a aula?{' '}
          <Link href="/perfil#suporte" className={supportLinkClass}>
            Fale com o suporte
          </Link>
        </li>
      </ul>
    </SideCard>
  );
}

function ToolsCard({ tools, mentoraHref }: { tools: Tool[]; mentoraHref: string | null }) {
  const rows = [
    ...tools.map((tool) => ({
      key: tool.slug,
      title: tool.title,
      hint: tool.hint,
      href: tool.href,
    })),
    ...(mentoraHref
      ? [
          {
            key: 'mentora-pri',
            title: 'Mentora Pri',
            hint: 'IA no ChatGPT: tire dúvidas ou mande um print',
            href: mentoraHref,
          },
        ]
      : []),
    {
      key: 'suporte',
      title: 'Problema com esta aula?',
      hint: 'Fale com o suporte',
      href: '/perfil#suporte',
    },
  ];
  return (
    <SideCard title="Para usar nesta aula" titleId="lesson-tools-title">
      <ul className="flex flex-col divide-y divide-border forced-colors:divide-[CanvasText]">
        {rows.map((row) => (
          <li key={row.key} className="py-1 first:pt-0 last:pb-0">
            {row.href ? (
              <Link
                href={row.href}
                className="flex min-h-11 flex-col justify-center rounded-md outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <span className="text-sm font-semibold text-foreground underline-offset-4 hover:underline">
                  {row.title}
                </span>
                {row.hint ? (
                  <span className="text-sm text-muted-foreground">{row.hint}</span>
                ) : null}
              </Link>
            ) : (
              <span className="flex min-h-11 flex-col justify-center">
                <span className="text-sm font-semibold text-foreground">{row.title}</span>
                <span className="text-sm text-muted-foreground">Em breve</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </SideCard>
  );
}

function LessonAside({
  journey,
  place,
  lessonId,
  tools,
  mentoraHref,
}: {
  journey: SllJourney;
  place: SllJourneyPlace;
  lessonId: string;
  tools: Tool[];
  mentoraHref: string | null;
}) {
  // Tela 1: a primeira aula mostra a missão inteira e onde pedir ajuda.
  if (place.kind === 'step' && place.isFirst) {
    return (
      <>
        <SideCard title="Sua missão 1: loja no ar" titleId="mission-title">
          <p className="text-sm text-muted-foreground">
            {journey.totalLessons} aulas · cerca de {approximateJourneyMinutes(journey.minutes)} de
            vídeo no total
          </p>
          <ol className="flex flex-col divide-y divide-border forced-colors:divide-[CanvasText]">
            {journey.steps.map((step) => (
              <li key={step.number} className="flex gap-3 py-2 text-sm">
                <span className="w-14 shrink-0 font-semibold text-link">Passo {step.number}</span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-foreground">{step.title}</span>
                  <span className="text-muted-foreground">
                    {step.lessons.length} {step.lessons.length === 1 ? 'aula' : 'aulas'} ·{' '}
                    {formatJourneyMinutes(step.minutes)}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </SideCard>
        <StuckCard mentoraHref={mentoraHref} />
      </>
    );
  }

  // Tela 5: a última aula aponta para onde ir depois da Missão 1.
  if (place.kind === 'step' && place.isLast) {
    const moment = place.step.moment;
    return (
      <>
        {moment.lessons.length ? (
          <SideCard title={moment.lessons[0]!.title} titleId="moment-title">
            <span className="order-first inline-flex w-fit rounded-full bg-warning/15 px-2.5 py-0.5 text-xs font-bold tracking-wide text-warning uppercase forced-colors:border forced-colors:border-[CanvasText]">
              Momento Soberana
            </span>
            <p className="text-sm text-muted-foreground">
              <Link href={sllJourneyLessonHref(moment.lessons[0]!.id)} className={supportLinkClass}>
                Assistir
              </Link>
              {moment.lessons[1] ? (
                <>
                  {' '}
                  e depois:{' '}
                  <Link
                    href={sllJourneyLessonHref(moment.lessons[1].id)}
                    className="rounded-md text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                  >
                    {moment.lessons[1].title}
                  </Link>
                </>
              ) : null}
            </p>
          </SideCard>
        ) : null}
        <SideCard title="Para onde ir agora" titleId="next-places-title">
          <ol className="flex flex-col gap-2 text-sm">
            <li className="flex flex-col">
              <Link href="/sll/plano-de-vendas" className={supportLinkClass}>
                1. Plano de vendas
              </Link>
              <span className="text-muted-foreground">
                Seu roteiro das próximas semanas (6 ações)
              </span>
            </li>
            <li className="flex flex-col">
              <Link href="/sll/mentalidade" className={supportLinkClass}>
                2. Mentalidade Soberana
              </Link>
              <span className="text-muted-foreground">Trilha Blindada de Mim Mesma (11 aulas)</span>
            </li>
            <li className="flex flex-col">
              <Link href="/sll/biblioteca" className={supportLinkClass}>
                3. Biblioteca
              </Link>
              <span className="text-muted-foreground">
                Consulte quando precisar: cupom, etiqueta, avaliações
              </span>
            </li>
          </ol>
        </SideCard>
        <FirstOrderCard journey={journey} compact />
      </>
    );
  }

  // Telas 3 e 4: as aulas do passo e as ferramentas da aula.
  if (place.kind === 'step') {
    return (
      <>
        <SideCard
          title={`Passo ${place.step.number} · ${place.step.title}`}
          titleId="step-lessons-title"
        >
          <JourneyLessonList lessons={place.step.lessons} activeLessonId={lessonId} />
        </SideCard>
        <ToolsCard tools={tools} mentoraHref={mentoraHref} />
      </>
    );
  }

  if (place.kind === 'moment') {
    return (
      <>
        <SideCard title="Momentos Soberana da sua jornada" titleId="moments-title">
          <ul className="flex flex-col gap-1">
            {journey.steps.flatMap((step) =>
              step.moment.lessons.map((lesson) => (
                <li key={lesson.id}>
                  <Link
                    href={sllJourneyLessonHref(lesson.id)}
                    aria-current={lesson.id === lessonId ? 'page' : undefined}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-2 py-1.5 text-sm text-foreground outline-none hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:bg-primary-soft aria-[current=page]:font-semibold aria-[current=page]:text-link"
                  >
                    <span className="min-w-0">{lesson.title}</span>
                    <span className="shrink-0 text-muted-foreground">
                      depois do Passo {step.number}
                    </span>
                  </Link>
                </li>
              )),
            )}
          </ul>
        </SideCard>
        <StuckCard mentoraHref={mentoraHref} />
      </>
    );
  }

  if (place.kind === 'order') {
    return (
      <>
        <FirstOrderCard journey={journey} />
        <StuckCard mentoraHref={mentoraHref} />
      </>
    );
  }

  return <StuckCard mentoraHref={mentoraHref} />;
}
