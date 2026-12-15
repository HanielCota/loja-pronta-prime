import type { Metadata } from 'next';
import Link from 'next/link';
import { Search } from 'lucide-react';
import { requireSllNewArea } from '@/features/sll/server/new-area';
import { getSllJourney } from '@/features/sll/server/journey';
import { sllLessonHref } from '@/features/sll/lesson-navigation';
import { filterLibraryModules, type LibraryModule } from '@/features/sll/library-search';
import { sllJourneyLessonHref } from '@/features/sll/journey';
import { FloatingLabelInput } from '@/components/ui/floating-label-input';
import { Button } from '@/components/ui/button';
import { JourneyPageHeader, journeyCard } from '@/features/sll/components/sll-journey-parts';
import { getParam, type SearchParams } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Biblioteca · SLL' };

type LibraryCategory = LibraryModule & { slug: string; hrefs: Map<string, string> };

/**
 * Tela 8 do roteiro: a antiga Etapa 3. As mesmas 18 aulas, nas mesmas 8 categorias, mais as 2
 * aulas de envio em Pedido. Sem o contador de obrigatórias: consulta não é obrigação.
 */
export default async function SllLibraryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireSllNewArea();
  const [{ journey, method }, params] = await Promise.all([getSllJourney(), searchParams]);
  const query = (getParam(params.q) ?? '').slice(0, 200);
  const stage = method?.stages.find((item) => item.slug === 'etapa-3');

  const categories: LibraryCategory[] = (stage?.modules ?? []).map((module) => {
    const hrefs = new Map(
      module.lessons.map((lesson) => [
        lesson.id,
        sllLessonHref(
          'method',
          lesson.id,
          `/sll/biblioteca#library-lesson-${module.id}-${lesson.id}`,
        ),
      ]),
    );
    const lessons = module.lessons.map((lesson) => ({
      id: lesson.id,
      title: lesson.title,
      description: lesson.description,
      completed: Boolean(lesson.completedAt),
    }));
    // As 2 aulas de envio saíram da jornada e moram aqui, em Pedido.
    if (module.slug === 'pedido') {
      for (const lesson of journey.orderLessons) {
        hrefs.set(lesson.id, sllJourneyLessonHref(lesson.id));
        lessons.push({
          id: lesson.id,
          title: lesson.title,
          description: null,
          completed: lesson.completed,
        });
      }
    }
    return { id: module.id, slug: module.slug, title: module.title, lessons, hrefs };
  });
  const visible = query
    ? filterLibraryModules(categories, query).map((module) => ({
        ...categories.find((item) => item.id === module.id)!,
        lessons: module.lessons,
      }))
    : categories;

  return (
    <>
      <JourneyPageHeader
        crumbs={[{ label: 'Biblioteca' }]}
        title="Biblioteca: consulte quando precisar"
      />
      <search>
        <form method="get" action="/sll/biblioteca" className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <FloatingLabelInput
              id="library-search"
              name="q"
              label="Buscar aula ou tema · ex.: cupom, etiqueta, avaliações"
              defaultValue={query}
              type="search"
              maxLength={200}
            />
          </div>
          <Button size="inline" variant="soft" className="min-h-12 px-4">
            <Search aria-hidden="true" /> Buscar
          </Button>
        </form>
      </search>
      {query ? (
        <output className="block text-body text-muted-foreground">
          {visible.length
            ? `Resultados para “${query}”.`
            : `Nenhuma aula encontrada para “${query}”. Tente outra palavra.`}{' '}
          <Link
            href="/sll/biblioteca"
            className="font-semibold text-link underline-offset-4 hover:underline"
          >
            Ver todas
          </Link>
        </output>
      ) : null}
      <div className="@container/library">
        <ul className="grid gap-4 @min-[36rem]/library:grid-cols-2 @min-[60rem]/library:grid-cols-4">
          {visible.map((category) => (
            <li key={category.id} id={category.slug} className="scroll-mt-8">
              <section
                className={`${journeyCard} h-full`}
                aria-labelledby={`category-${category.id}`}
              >
                <h2
                  id={`category-${category.id}`}
                  className="text-body font-semibold text-foreground"
                >
                  {category.title}{' '}
                  <span className="font-normal text-muted-foreground">
                    · {category.lessons.length}
                  </span>
                </h2>
                <ul className="flex flex-col">
                  {category.lessons.map((lesson) => (
                    <li key={lesson.id} id={`library-lesson-${category.id}-${lesson.id}`}>
                      <Link
                        href={category.hrefs.get(lesson.id) ?? '/sll/biblioteca'}
                        className="flex min-h-11 items-center rounded-md py-1.5 text-sm text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                      >
                        {lesson.title}
                        {lesson.completed ? <span className="sr-only"> (concluída)</span> : null}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
