import inventory from '../../../data/sll/initial-content.json';
import pandaCatalog from '../../../data/sll/panda-videos.json';
import { lessonPublicationIssue } from '@/features/admin/publication-rules';
import { isSafeContentDestination } from '@/lib/urls';
import { pandaVideoId } from './panda-video';

export type InitialSllLesson = {
  slug: string;
  title: string;
  description: string | null;
  durationMinutes: number | null;
  countsTowardProgress: boolean;
  videoId?: string;
  relatedLessonSlug?: string | undefined;
};

type InitialSllModule = {
  slug: string;
  title: string;
  description?: string;
  lessons: InitialSllLesson[];
};

type InitialSllStage = {
  slug: string;
  title: string;
  description?: string;
  modules: InitialSllModule[];
};

export type InitialSllTrack = {
  kind: 'welcome' | 'method' | 'complementary_course';
  slug: string;
  title: string;
  description: string;
  position: number;
  featured: boolean;
  stages: InitialSllStage[];
};

export type InitialSllContent = {
  tracks: InitialSllTrack[];
  resources: typeof inventory.resources;
};

const actionLinks: Record<string, string> = {
  'dia-2-titulos-e-descricoes': 'titulos-descricao-precificacao',
  'dia-3-fotos-de-capa': 'anuncios-automaticos-fotos',
  'dia-4-oferta': 'desconto',
  'dia-5-atendimento-e-pedidos': 'como-gerar-etiqueta',
  'dia-6-revisao-da-semana': 'informacoes-gerenciais',
  'cupom-de-novo-seguidor': 'cupons',
  'videos-curtos-shopee-videos': 'videos-shopee-videos',
  'oferta-relampago': 'oferta-relampago-da-loja',
  'duplicar-anuncios': 'duplicando-anuncios-do-jeito-certo',
  'gerar-etiqueta-antes-do-primeiro-pedido': 'como-gerar-etiqueta',
  'responder-chat-em-12-horas': 'chat-de-ouro-avaliacoes-reputacao',
  'primeiras-avaliacoes': 'primeiras-avaliacoes',
};

function lesson(
  slug: string,
  title: string,
  description: string | null = null,
  durationMinutes: number | null = null,
  countsTowardProgress = true,
): InitialSllLesson {
  return { slug, title, description, durationMinutes, countsTowardProgress };
}

/** Build the catalog shipped with the release from its checked-in inventory. */
export function initialSllContent(): InitialSllContent {
  const tracks: InitialSllTrack[] = [
    {
      kind: 'welcome',
      slug: 'comece-aqui',
      title: 'Comece aqui',
      description:
        'Antes de começar as aulas, assista a esta mensagem da Pri. Ela vai te mostrar como aproveitar o SLL com clareza, no seu ritmo e com um caminho simples para começar.',
      position: 0,
      featured: false,
      stages: [
        {
          slug: 'boas-vindas',
          title: 'Trilha de boas-vindas',
          modules: [
            {
              slug: 'aulas',
              title: 'Aulas',
              lessons: inventory.welcomeLessons.map(([slug, title]) => lesson(slug!, title!)),
            },
          ],
        },
      ],
    },
    {
      kind: 'method',
      slug: 'metodo-sll',
      title: 'Método SLL',
      description: 'Sistema Loja Lucrativa — em 3 etapas sua loja no ar e vendendo.',
      position: 1,
      featured: false,
      stages: [
        {
          slug: 'etapa-1',
          title: 'Sua loja no ar em 7 dias',
          description:
            'Tudo que você precisa pra criar a sua loja e colocar ela no ar pronta pra vender em apenas 4 passos. Em 7 dias, sua loja no ar com produtos prontos e validados!',
          modules: inventory.stage1Steps.map((step) => ({
            slug: step.slug,
            title: step.title,
            lessons: step.lessons.map((item) =>
              lesson(item.slug, item.title, item.description, item.duration),
            ),
          })),
        },
        {
          slug: 'etapa-2',
          title: 'Seu plano de 7 dias',
          description: 'Saiba o que priorizar na sua loja e siga o passo a passo de cada ação.',
          modules: [
            ...inventory.stage2Priorities.map((item) => ({
              slug: item.slug,
              title: item.title,
              lessons: [
                {
                  ...lesson('acao-principal', item.lesson, item.description),
                  relatedLessonSlug: actionLinks[item.slug],
                },
              ],
            })),
            {
              slug: 'acoes-complementares',
              title: 'Ações complementares',
              description:
                'Aprofunde o que fizer sentido para sua loja. Estas ações não entram na contagem das 6 prioridades.',
              lessons: inventory.stage2OptionalActions.map(([slug, title, description]) => ({
                ...lesson(slug!, title!, description!, null, false),
                relatedLessonSlug: actionLinks[slug!],
              })),
            },
          ],
        },
        {
          slug: 'etapa-3',
          title: 'Biblioteca de Conhecimento',
          description:
            'Consulte as aulas sobre a Central do Vendedor. Use a busca ou navegue por categoria.',
          modules: inventory.stage3Categories.map((category) => ({
            slug: category.slug,
            title: category.title,
            lessons: category.lessons.map(([slug, title, description]) =>
              lesson(slug!, title!, description!),
            ),
          })),
        },
      ],
    },
    ...inventory.courses.map((course, position): InitialSllTrack => ({
      kind: 'complementary_course',
      slug: course.slug,
      title: course.title,
      description: course.description,
      position,
      featured: course.slug === 'shopee-ads-completo',
      stages: [
        {
          slug: 'curso',
          title: course.title,
          modules: [
            {
              slug: 'aulas',
              title: 'Aulas',
              lessons: course.lessons.map(([slug, title, duration]) =>
                lesson(String(slug), String(title), null, Number(duration)),
              ),
            },
          ],
        },
      ],
    })),
  ];

  const videoByPath = new Map(
    pandaCatalog.sections.flatMap((section) =>
      section.groups.flatMap((group) =>
        group.lessons.map(
          (item) =>
            [
              `${group.project.trackSlug}/${group.project.stageSlug}/${group.project.moduleSlug}/${item.projectLessonSlug}`,
              item.videoId,
            ] as const,
        ),
      ),
    ),
  );
  for (const track of tracks)
    for (const stage of track.stages)
      for (const group of stage.modules)
        for (const item of group.lessons) {
          const videoId = videoByPath.get(`${track.slug}/${stage.slug}/${group.slug}/${item.slug}`);
          if (videoId) item.videoId = videoId;
        }

  const content = { tracks, resources: structuredClone(inventory.resources) };
  validateInitialSllContent(content);
  return content;
}

/** Validate inventory fields and references before opening a write transaction. */
export function validateInitialSllContent(content: InitialSllContent): void {
  let lessons = 0;
  let videos = 0;
  const trackSlugs = new Set<string>();
  for (const track of content.tracks) {
    if (trackSlugs.has(track.slug)) {
      throw new Error(`Duplicate track slug: ${track.slug}.`);
    }

    trackSlugs.add(track.slug);
    const countsBySlug = new Map<string, number>();
    const references: Array<{ path: string; sourceSlug: string; targetSlug: string }> = [];
    const stageSlugs = new Set<string>();
    for (const stage of track.stages) {
      const stagePath = `${track.slug}/${stage.slug}`;
      if (stageSlugs.has(stage.slug)) {
        throw new Error(`Duplicate stage: ${stagePath}.`);
      }

      stageSlugs.add(stage.slug);
      const moduleSlugs = new Set<string>();
      for (const group of stage.modules) {
        const modulePath = `${stagePath}/${group.slug}`;
        if (moduleSlugs.has(group.slug)) {
          throw new Error(`Duplicate module: ${modulePath}.`);
        }

        moduleSlugs.add(group.slug);
        const lessonSlugs = new Set<string>();
        for (const item of group.lessons) {
          const path = `${modulePath}/${item.slug}`;
          if (lessonSlugs.has(item.slug)) {
            throw new Error(`Duplicate lesson: ${path}.`);
          }

          lessonSlugs.add(item.slug);
          countsBySlug.set(item.slug, (countsBySlug.get(item.slug) ?? 0) + 1);
          if (item.relatedLessonSlug) {
            references.push({ path, sourceSlug: item.slug, targetSlug: item.relatedLessonSlug });
          }

          const duration = item.durationMinutes;
          if (
            duration !== null &&
            (!Number.isInteger(duration) || duration < 1 || duration > 32_767)
          ) {
            throw new Error(`Invalid lesson duration: ${path}.`);
          }

          if (item.videoId && pandaVideoId(item.videoId) !== item.videoId) {
            throw new Error(`Invalid video ID: ${path}.`);
          }

          const blocks = item.videoId
            ? [{ kind: 'video' as const, data: { provider: 'pandavideo', videoId: item.videoId } }]
            : [];
          if (lessonPublicationIssue(item.title, item.description, blocks)) {
            throw new Error(`Invalid lesson content: ${path}.`);
          }

          lessons++;
          if (item.videoId) {
            videos++;
          }
        }
      }
    }

    for (const { path, sourceSlug, targetSlug } of references) {
      const candidates = (countsBySlug.get(targetSlug) ?? 0) - Number(sourceSlug === targetSlug);
      if (candidates !== 1) {
        throw new Error(`Invalid or ambiguous lesson reference: ${path}.`);
      }
    }
  }

  if (content.tracks.length !== 5 || lessons !== 83 || videos !== 70) {
    throw new Error('The initial catalog must contain 5 tracks, 83 lessons and 70 videos.');
  }

  if (
    content.resources.length !== 8 ||
    new Set(content.resources.map(({ slug }) => slug)).size !== 8
  ) {
    throw new Error('The initial catalog must contain 8 distinct resources.');
  }

  for (const resource of content.resources) {
    if (resource.destination && !isSafeContentDestination(resource.destination)) {
      throw new Error(`Invalid resource destination: ${resource.slug}.`);
    }
  }
}
