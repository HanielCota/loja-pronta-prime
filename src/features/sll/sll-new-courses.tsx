import Link from 'next/link';
import { cn } from '@/lib/utils';
import { getSllPublishedTracks } from './server/catalog';
import { getZeComplementaryCatalog } from '@/features/ze-mauro/server/catalog';
import { zeLessonVideo } from '@/features/ze-mauro/course';
import { sllCoursePlatformHref } from './course-platform';
import { formatJourneyMinutes } from './journey';
import { JourneyPageHeader, journeyCard } from './components/sll-journey-parts';

/** A Blindada mudou para Mentalidade Soberana; Shopee vem primeiro, que é o foco do SLL. */
const MINDSET_COURSE_SLUG = 'mentalidade-blindada';

const PLATFORM_COURSES = [
  {
    slug: 'tiktok-shop',
    title: 'Curso TikTok Shop',
    description: 'Iniciando a operação, marketing e promoções, afiliados.',
  },
  {
    slug: 'mercado-livre',
    title: 'Curso Mercado Livre',
    description: 'Primeiros passos: publicar, marketing, promoções, afiliados e cupons.',
  },
] as const;

type CourseCard = {
  key: string;
  href: string;
  title: string;
  description: string | null;
  summary: string;
};

function CourseLink({ card, highlighted }: { card: CourseCard; highlighted?: boolean }) {
  return (
    <Link
      href={card.href}
      className={cn(
        journeyCard,
        'h-full gap-1 outline-none hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-colors',
        highlighted && 'ring-2 ring-link forced-colors:ring-[Highlight]',
      )}
    >
      <span className="text-body font-semibold text-foreground">{card.title}</span>
      {card.description ? (
        <span className="text-sm text-pretty text-foreground">{card.description}</span>
      ) : null}
      <span className="text-sm text-muted-foreground">{card.summary}</span>
    </Link>
  );
}

function CourseGroup({
  id,
  title,
  cards,
  highlightFirst = false,
}: {
  id: string;
  title: string;
  cards: CourseCard[];
  highlightFirst?: boolean;
}) {
  if (cards.length === 0) return null;
  return (
    <section aria-labelledby={id} className="@container flex flex-col gap-3">
      <h2 id={id} className="text-body font-semibold text-foreground">
        {title}
      </h2>
      <ul className="grid gap-4 @xl:grid-cols-2">
        {cards.map((card, index) => (
          <li key={card.key} className="flex min-w-0 flex-col">
            <CourseLink card={card} highlighted={highlightFirst && index === 0} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Tela 9 do roteiro: "Para quando sua loja já estiver no ar". Shopee primeiro; TikTok e Mercado
 * Livre num bloco separado, só com as aulas prontas (as "em breve" ficam escondidas).
 */
export async function SllNewCourses() {
  const [courses, ...platformCatalogs] = await Promise.all([
    getSllPublishedTracks('complementary_course'),
    ...PLATFORM_COURSES.map((course) => getZeComplementaryCatalog(course.slug)),
  ]);

  const shopee: CourseCard[] = courses
    .filter((course) => course.slug !== MINDSET_COURSE_SLUG)
    .map((course) => {
      const lessons = course.stages.flatMap((stage) =>
        stage.modules.flatMap((module) => module.lessons),
      );
      const minutes = lessons.reduce((total, lesson) => total + (lesson.durationMinutes ?? 0), 0);
      return {
        key: course.id,
        href: `/sll/cursos/${course.slug}`,
        title: course.title,
        description: course.description,
        summary: `${lessons.length} ${lessons.length === 1 ? 'aula' : 'aulas'}${minutes ? ` · ${formatJourneyMinutes(minutes)}` : ''}`,
      };
    });

  const marketplaces: CourseCard[] = PLATFORM_COURSES.flatMap((course, index) => {
    const stage = platformCatalogs[index]?.stage;
    if (!stage) return [];
    const ready = stage.modules
      .flatMap((module) => module.lessons)
      .filter((lesson) => zeLessonVideo(lesson.blocks)).length;
    if (ready === 0) return [];
    return [
      {
        key: course.slug,
        href: sllCoursePlatformHref(course.slug),
        title: course.title,
        description: course.description,
        summary: `${ready} ${ready === 1 ? 'aula' : 'aulas'}`,
      },
    ];
  });

  return (
    <>
      <JourneyPageHeader
        crumbs={[{ label: 'Cursos complementares' }]}
        title="Para quando sua loja já estiver no ar"
      />
      <CourseGroup
        id="shopee-courses-title"
        title="Shopee: aprofunde"
        cards={shopee}
        highlightFirst
      />
      <CourseGroup
        id="marketplace-courses-title"
        title="Outros marketplaces"
        cards={marketplaces}
      />
      {shopee.length === 0 && marketplaces.length === 0 ? (
        <p className={journeyCard}>Ainda não há cursos complementares publicados.</p>
      ) : null}
    </>
  );
}
