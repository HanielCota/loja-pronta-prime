/**
 * A área nova do SLL ("Minha jornada"): reorganiza as aulas que já existem, sem gravar nada de
 * novo. Os passos, os nomes e a ordem seguem o roteiro aprovado pelo dono ("Área de membros do
 * SLL: a jornada tela a tela"). As aulas são achadas pelo slug, que não muda quando o admin edita
 * o título; uma aula despublicada simplesmente some da jornada.
 */

export type SllJourneyStepConfig = {
  number: number;
  title: string;
  lessons: readonly string[];
  /** O vídeo de mentalidade que vem depois do passo, como recompensa. */
  moment: { label: string; lessons: readonly string[] };
};

export const SLL_JOURNEY_STEPS: readonly SllJourneyStepConfig[] = [
  {
    number: 1,
    title: 'Ative sua conta de vendedora',
    lessons: ['comece-por-aqui', 'credenciamento-shopee-vinculacao-escala-shop'],
    moment: { label: 'A tribo das soberanas', lessons: ['a-tribo-das-soberanas'] },
  },
  {
    number: 2,
    title: 'Conecte o fornecedor e escolha os produtos',
    lessons: [
      'se-ambientando-envio-velox',
      'conectando-loja-envio-velox-fornecedor',
      'configuracoes-essenciais-loja-pos-fornecedor',
    ],
    moment: {
      label: 'A decisão para se tornar uma soberana',
      lessons: ['a-decisao-para-se-tornar-uma-soberana'],
    },
  },
  {
    number: 3,
    title: 'Coloque seus produtos no ar com poucos cliques',
    lessons: [
      'anuncios-automaticos-fotos',
      'titulos-descricao-precificacao',
      'categoria-produto-gps-venda',
      'especificacoes-produto',
      'informacoes-fiscais',
    ],
    moment: {
      label: 'Como a Pri começou: do CLT à própria loja',
      lessons: ['de-clt-a-2-milhoes'],
    },
  },
  {
    number: 4,
    title: 'Prepare a loja para vender',
    lessons: [
      'ativar-uma-promocao',
      'impulsionar-anuncios-gratuitamente',
      'proximos-passos-o-que-fazer-agora',
    ],
    moment: {
      label: 'Entrevista Lari e Leo · Você vai agir por decisão e não por condição',
      lessons: ['entrevista-lari-e-leo', 'agir-por-decisao'],
    },
  },
];

/** As aulas de envio saem da frente da jornada: só servem quando chega o primeiro pedido. */
export const SLL_ORDER_LESSONS = [
  {
    slug: 'envio-pedidos-nao-assinante-envio-velox',
    label: 'Envio de pedidos: quem NÃO é assinante da Envio Velox',
  },
  {
    slug: 'envio-pedidos-assinante-envio-velox',
    label: 'Envio de pedidos: quem É assinante da Envio Velox',
  },
] as const;

/** "Boas-vindas ao SLL": fica na Mentalidade Soberana, fora da porta de entrada. */
export const SLL_WELCOME_MESSAGE_SLUG = 'boas-vindas';

/**
 * Textos de "Sobre a aula" reescritos no roteiro: tiram promessas ("vendendo", "em 10 minutos")
 * e avisam o que a aluna pode fazer enquanto espera. As outras aulas usam o texto do admin.
 */
export const SLL_JOURNEY_DESCRIPTIONS: Readonly<Record<string, string>> = {
  'comece-por-aqui':
    'A Pri te dá as boas-vindas e explica como funciona a sua primeira missão: deixar a loja montada, no seu ritmo, com 30 minutos a 1 hora e meia por dia. Depois deste vídeo, já vem a primeira aula prática.',
  'credenciamento-shopee-vinculacao-escala-shop':
    'O primeiro passo prático: fazer o cadastro e o credenciamento da sua conta de vendedora na Shopee e vincular à Escala Shop. A aprovação da Shopee pode levar um tempo: enquanto isso, você já pode seguir para o Passo 2.',
  'titulos-descricao-precificacao':
    'Esta aula cobre os três elementos que fazem o anúncio vender: título, descrição e preço. Use as ferramentas ao lado enquanto assiste, sem sair da aula.',
  'proximos-passos-o-que-fazer-agora':
    'Você concluiu a Missão 1 com a loja no ar. Esta aula mostra o que priorizar agora para a loja crescer e onde continuar.',
};

/** No Passo 3, as ferramentas aparecem dentro de todas as aulas, não só em algumas. */
const STEP_3_TOOLS = ['anuncio-lucrativo', 'calculadora-preco-shopee', 'fotografo-profissional'];
export const SLL_JOURNEY_LESSON_TOOLS: Readonly<Record<string, readonly string[]>> =
  Object.fromEntries(SLL_JOURNEY_STEPS[2]!.lessons.map((slug) => [slug, STEP_3_TOOLS]));

/** Frase curta de cada ferramenta no cartão "Para usar nesta aula". */
export const SLL_JOURNEY_TOOL_HINTS: Readonly<Record<string, string>> = {
  'anuncio-lucrativo': 'Monte título e descrição do produto',
  'calculadora-preco-shopee': 'Descubra por quanto cadastrar',
  'fotografo-profissional': 'Melhore as fotos do produto',
  'artista-de-loja': 'Logo e descrição da loja',
};

export type SllJourneySourceLesson = {
  id: string;
  slug: string;
  title: string;
  durationMinutes: number | null;
  completed: boolean;
  viewed: boolean;
};

export type SllJourneyLesson = SllJourneySourceLesson;

export type SllJourneyStep = {
  number: number;
  title: string;
  lessons: SllJourneyLesson[];
  minutes: number;
  status: 'done' | 'current' | 'pending';
  moment: { label: string; lessons: SllJourneyLesson[] };
};

export type SllJourney = {
  steps: SllJourneyStep[];
  totalLessons: number;
  completedLessons: number;
  minutes: number;
  /** A aula da vez: a primeira ainda não concluída, na ordem dos passos. */
  currentLessonId: string | null;
  firstLessonId: string | null;
  /** Ela já abriu ou concluiu alguma aula da jornada (decide a primeira entrada). */
  started: boolean;
  orderLessons: Array<SllJourneyLesson & { label: string }>;
  welcomeMessage: SllJourneyLesson | null;
};

/** Monta a jornada com as aulas publicadas (de qualquer trilha), achadas pelo slug. */
export function buildSllJourney(source: readonly SllJourneySourceLesson[]): SllJourney {
  const bySlug = new Map(source.map((lesson) => [lesson.slug, lesson]));
  const pick = (slugs: readonly string[]) =>
    slugs.flatMap((slug) => {
      const lesson = bySlug.get(slug);
      return lesson ? [lesson] : [];
    });

  const flat = SLL_JOURNEY_STEPS.flatMap((step) => pick(step.lessons));
  const current = flat.find((lesson) => !lesson.completed) ?? null;
  let foundCurrent = false;
  const steps = SLL_JOURNEY_STEPS.map((config): SllJourneyStep => {
    const lessons = pick(config.lessons);
    const done = lessons.length > 0 && lessons.every((lesson) => lesson.completed);
    const isCurrent = !foundCurrent && !done && lessons.length > 0;
    if (isCurrent) foundCurrent = true;
    return {
      number: config.number,
      title: config.title,
      lessons,
      minutes: sumMinutes(lessons),
      status: done ? 'done' : isCurrent ? 'current' : 'pending',
      moment: { label: config.moment.label, lessons: pick(config.moment.lessons) },
    };
  });
  const tracked = [
    ...flat,
    ...steps.flatMap((step) => step.moment.lessons),
    ...pick(SLL_ORDER_LESSONS.map((item) => item.slug)),
  ];

  return {
    steps,
    totalLessons: flat.length,
    completedLessons: flat.filter((lesson) => lesson.completed).length,
    minutes: sumMinutes(flat),
    currentLessonId: current?.id ?? null,
    firstLessonId: flat[0]?.id ?? null,
    started: tracked.some((lesson) => lesson.viewed || lesson.completed),
    orderLessons: SLL_ORDER_LESSONS.flatMap((item) => {
      const lesson = bySlug.get(item.slug);
      return lesson ? [{ ...lesson, label: item.label }] : [];
    }),
    welcomeMessage: bySlug.get(SLL_WELCOME_MESSAGE_SLUG) ?? null,
  };
}

function sumMinutes(lessons: readonly SllJourneyLesson[]) {
  return lessons.reduce((total, lesson) => total + (lesson.durationMinutes ?? 0), 0);
}

export type SllJourneyPlace =
  | {
      kind: 'step';
      step: SllJourneyStep;
      /** Posição dentro do passo, a partir de 1. */
      number: number;
      previous: SllJourneyLesson | null;
      next: SllJourneyLesson | null;
      isFirst: boolean;
      isLast: boolean;
    }
  | { kind: 'moment'; step: SllJourneyStep }
  | { kind: 'order' }
  | { kind: 'welcome' };

/** Onde a aula fica na jornada, com a anterior e a próxima na ordem dos 4 passos. */
export function findSllJourneyPlace(journey: SllJourney, lessonId: string): SllJourneyPlace | null {
  const flat = journey.steps.flatMap((step) => step.lessons);
  const index = flat.findIndex((lesson) => lesson.id === lessonId);
  if (index >= 0) {
    const step = journey.steps.find((item) => item.lessons.some((l) => l.id === lessonId))!;
    return {
      kind: 'step',
      step,
      number: step.lessons.findIndex((lesson) => lesson.id === lessonId) + 1,
      previous: flat[index - 1] ?? null,
      next: flat[index + 1] ?? null,
      isFirst: index === 0,
      isLast: index === flat.length - 1,
    };
  }
  const momentStep = journey.steps.find((step) =>
    step.moment.lessons.some((lesson) => lesson.id === lessonId),
  );
  if (momentStep) return { kind: 'moment', step: momentStep };
  if (journey.orderLessons.some((lesson) => lesson.id === lessonId)) return { kind: 'order' };
  if (journey.welcomeMessage?.id === lessonId) return { kind: 'welcome' };
  return null;
}

/** "1h30", "26 min": a duração como aparece nos cartões da jornada. */
export function formatJourneyMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h${String(rest).padStart(2, '0')}` : `${hours}h`;
}

/** "cerca de 1h30": o total arredondado para a meia hora mais próxima. */
export function approximateJourneyMinutes(minutes: number) {
  const rounded = Math.max(30, Math.round(minutes / 30) * 30);
  return formatJourneyMinutes(rounded);
}

export const SLL_JOURNEY_PATH = '/sll/jornada';
export const sllJourneyLessonHref = (lessonId: string) =>
  `${SLL_JOURNEY_PATH}/aula/${encodeURIComponent(lessonId)}`;
