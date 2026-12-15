import { describe, expect, it } from 'bun:test';
import {
  SLL_JOURNEY_STEPS,
  SLL_ORDER_LESSONS,
  approximateJourneyMinutes,
  buildSllJourney,
  findSllJourneyPlace,
  formatJourneyMinutes,
  type SllJourneySourceLesson,
} from './journey';

const allSlugs = [
  ...SLL_JOURNEY_STEPS.flatMap((step) => [...step.lessons, ...step.moment.lessons]),
  ...SLL_ORDER_LESSONS.map((item) => item.slug),
  'boas-vindas',
];

function lessons(overrides: Record<string, Partial<SllJourneySourceLesson>> = {}) {
  return allSlugs.map((slug): SllJourneySourceLesson => ({
    id: `id-${slug}`,
    slug,
    title: slug,
    durationMinutes: 5,
    completed: false,
    viewed: false,
    ...overrides[slug],
  }));
}

describe('buildSllJourney', () => {
  it('monta os 4 passos com as 13 aulas na ordem do roteiro', () => {
    const journey = buildSllJourney(lessons());
    expect(journey.steps.map((step) => step.lessons.length)).toEqual([2, 3, 5, 3]);
    expect(journey.totalLessons).toBe(13);
    expect(journey.firstLessonId).toBe('id-comece-por-aqui');
    expect(journey.currentLessonId).toBe('id-comece-por-aqui');
    expect(journey.steps.map((step) => step.status)).toEqual([
      'current',
      'pending',
      'pending',
      'pending',
    ]);
    expect(journey.started).toBe(false);
    expect(journey.welcomeMessage?.slug).toBe('boas-vindas');
    expect(journey.orderLessons).toHaveLength(2);
  });

  it('marca o passo concluído e leva a aula da vez para o próximo passo', () => {
    const journey = buildSllJourney(
      lessons({
        'comece-por-aqui': { completed: true },
        'credenciamento-shopee-vinculacao-escala-shop': { completed: true },
        'se-ambientando-envio-velox': { completed: true },
      }),
    );
    expect(journey.steps[0]!.status).toBe('done');
    expect(journey.steps[1]!.status).toBe('current');
    expect(journey.currentLessonId).toBe('id-conectando-loja-envio-velox-fornecedor');
    expect(journey.completedLessons).toBe(3);
    expect(journey.started).toBe(true);
  });

  it('conta como começada quem só abriu um Momento Soberana', () => {
    const journey = buildSllJourney(lessons({ 'a-tribo-das-soberanas': { viewed: true } }));
    expect(journey.started).toBe(true);
  });

  it('ignora aulas despublicadas sem quebrar os passos', () => {
    const journey = buildSllJourney(
      lessons().filter((lesson) => lesson.slug !== 'informacoes-fiscais'),
    );
    expect(journey.totalLessons).toBe(12);
    expect(journey.steps[2]!.lessons).toHaveLength(4);
  });

  it('fica sem aula da vez quando tudo foi concluído', () => {
    const done = Object.fromEntries(allSlugs.map((slug) => [slug, { completed: true }]));
    const journey = buildSllJourney(lessons(done));
    expect(journey.currentLessonId).toBeNull();
    expect(journey.steps.every((step) => step.status === 'done')).toBe(true);
  });
});

describe('findSllJourneyPlace', () => {
  const journey = buildSllJourney(lessons());

  it('liga a última aula de um passo à primeira do passo seguinte', () => {
    const place = findSllJourneyPlace(journey, 'id-credenciamento-shopee-vinculacao-escala-shop');
    expect(place?.kind).toBe('step');
    if (place?.kind !== 'step') return;
    expect(place.number).toBe(2);
    expect(place.previous?.slug).toBe('comece-por-aqui');
    expect(place.next?.slug).toBe('se-ambientando-envio-velox');
  });

  it('reconhece a primeira e a última aula da missão', () => {
    const first = findSllJourneyPlace(journey, 'id-comece-por-aqui');
    const last = findSllJourneyPlace(journey, 'id-proximos-passos-o-que-fazer-agora');
    expect(first?.kind === 'step' && first.isFirst).toBe(true);
    expect(last?.kind === 'step' && last.isLast && last.next === null).toBe(true);
  });

  it('separa Momentos Soberana, envio e boas-vindas', () => {
    expect(findSllJourneyPlace(journey, 'id-agir-por-decisao')).toMatchObject({
      kind: 'moment',
      step: { number: 4 },
    });
    expect(findSllJourneyPlace(journey, 'id-envio-pedidos-assinante-envio-velox')?.kind).toBe(
      'order',
    );
    expect(findSllJourneyPlace(journey, 'id-boas-vindas')?.kind).toBe('welcome');
    expect(findSllJourneyPlace(journey, 'outra-aula')).toBeNull();
  });
});

describe('durações', () => {
  it('escreve minutos e horas como nos cartões', () => {
    expect(formatJourneyMinutes(26)).toBe('26 min');
    expect(formatJourneyMinutes(90)).toBe('1h30');
    expect(formatJourneyMinutes(120)).toBe('2h');
  });

  it('arredonda o total para a meia hora mais próxima', () => {
    expect(approximateJourneyMinutes(88)).toBe('1h30');
    expect(approximateJourneyMinutes(10)).toBe('30 min');
  });
});
