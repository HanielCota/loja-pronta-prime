import { and, eq, inArray, isNull, notExists, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import * as schema from '@/server/db/schema';
import { ASSISTANT_GUIDES, TOOL_MATERIALS_RESOURCE_SLUG } from '../catalog';

const {
  learningContentImports,
  learningLessons,
  learningModules,
  learningNodeDrafts,
  learningNodeHistory,
  learningResourceLessons,
  learningResources,
  learningStages,
  learningTracks,
} = schema;

const RELEASE = 'sll-tools-2026-10-07';
const RESOURCES = [
  {
    slug: 'simulador-descontos',
    groupKey: 'calculadora',
    groupTitle: 'Calculadoras',
    title: 'Simulador de descontos',
    description: 'Veja quanto sobra depois de oferecer desconto e cupom.',
    buttonLabel: 'Simular desconto',
    destination: '/sll/recursos/simulador-descontos',
    position: 1,
  },
  {
    slug: 'calculadora-anuncios',
    groupKey: 'calculadora',
    groupTitle: 'Calculadoras',
    title: 'Calculadora de anúncios',
    description: 'Calcule quanto pode gastar em anúncios por venda sem perder seu lucro.',
    buttonLabel: 'Calcular anúncios',
    destination: '/sll/recursos/calculadora-anuncios',
    position: 2,
  },
  {
    slug: TOOL_MATERIALS_RESOURCE_SLUG,
    groupKey: 'materiais',
    groupTitle: 'Guias e planilhas',
    title: 'Materiais para sua loja',
    description: 'Guias, planilhas e arquivos das aulas, reunidos em um lugar.',
    buttonLabel: 'Ver materiais',
    destination: '/sll/recursos/materiais',
    position: 0,
  },
];
const CALCULATOR_LINKS: Record<string, string[]> = {
  'calculadora-preco-shopee': ['titulos-descricao-precificacao', 'minha-renda'],
  'simulador-descontos': [
    'desconto',
    'cupons',
    'oferta-relampago-da-loja',
    'campanha-ofertas-oficiais',
  ],
  'calculadora-anuncios': [
    'encontrando-seu-roas-perfeito',
    'como-evitar-o-prejuizo',
    'metricas-dos-anuncios',
    'metricas-dos-anuncios-parte-2',
  ],
};

/** Apply the tools release once and preserve resources with administrator edits. */
export async function importSllTools(pool: Pool) {
  const client = await pool.connect();
  try {
    const db = drizzle(client, { schema });
    return await db.transaction(async (tx) => {
      await tx.execute(sql`set local lock_timeout = '30s'`);
      // Keep the original release lock for compatibility with an overlapping older deploy.
      await tx.execute(sql`select pg_advisory_xact_lock(748310072::bigint)`);
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended('learning-collection:resource:root', 0))`,
      );

      const [release] = await tx
        .insert(learningContentImports)
        .values({ key: RELEASE })
        .onConflictDoNothing()
        .returning({ key: learningContentImports.key });
      if (!release) {
        return { applied: false, resources: 0, links: 0 };
      }

      const created = await tx
        .insert(learningResources)
        .values(RESOURCES.map((resource) => ({ ...resource, status: 'published' as const })))
        .onConflictDoNothing()
        .returning({ id: learningResources.id });
      const resourceSlugs = [
        'calculadora-preco-shopee',
        ...RESOURCES.map(({ slug }) => slug),
        ...Object.keys(ASSISTANT_GUIDES),
      ];
      const resources = await tx
        .select()
        .from(learningResources)
        .where(
          and(
            inArray(learningResources.slug, resourceSlugs),
            eq(learningResources.status, 'published'),
            isNull(learningResources.archivedAt),
            notExists(
              tx
                .select({ id: learningNodeDrafts.nodeId })
                .from(learningNodeDrafts)
                .where(
                  and(
                    eq(learningNodeDrafts.kind, 'resource'),
                    eq(learningNodeDrafts.nodeId, learningResources.id),
                  ),
                ),
            ),
            notExists(
              tx
                .select({ id: learningNodeHistory.nodeId })
                .from(learningNodeHistory)
                .where(
                  and(
                    eq(learningNodeHistory.kind, 'resource'),
                    eq(learningNodeHistory.nodeId, learningResources.id),
                  ),
                ),
            ),
          ),
        );
      if (!resources.length) {
        return { applied: true, resources: created.length, links: 0 };
      }

      const published = await tx
        .select({ id: learningLessons.id, slug: learningLessons.slug })
        .from(learningLessons)
        .innerJoin(learningModules, eq(learningModules.id, learningLessons.moduleId))
        .innerJoin(learningStages, eq(learningStages.id, learningModules.stageId))
        .innerJoin(learningTracks, eq(learningTracks.id, learningStages.trackId))
        .where(
          and(
            eq(learningTracks.expert, 'pri'),
            eq(learningTracks.status, 'published'),
            eq(learningStages.status, 'published'),
            eq(learningModules.status, 'published'),
            eq(learningLessons.status, 'published'),
            isNull(learningTracks.archivedAt),
            isNull(learningStages.archivedAt),
            isNull(learningModules.archivedAt),
            isNull(learningLessons.archivedAt),
          ),
        );
      const existing = await tx
        .select()
        .from(learningResourceLessons)
        .where(
          inArray(
            learningResourceLessons.resourceId,
            resources.map(({ id }) => id),
          ),
        );
      const lessonsBySlug = new Map<string, string[]>();
      for (const { id, slug } of published) {
        const matches = lessonsBySlug.get(slug);
        if (matches) {
          matches.push(id);
        } else {
          lessonsBySlug.set(slug, [id]);
        }
      }

      const linksByResource = new Map<string, Set<string>>();
      for (const { resourceId, lessonId } of existing) {
        let ids = linksByResource.get(resourceId);
        if (!ids) {
          ids = new Set();
          linksByResource.set(resourceId, ids);
        }

        ids.add(lessonId);
      }

      const history: Array<typeof learningNodeHistory.$inferInsert> = [];
      const newLinks: Array<typeof learningResourceLessons.$inferInsert> = [];
      for (const resource of resources) {
        const { slug } = resource;
        const current = linksByResource.get(resource.id);
        const selected = CALCULATOR_LINKS[slug] ?? ASSISTANT_GUIDES[slug]?.lessonSlugs ?? [];
        const related =
          slug === 'mentora-pri'
            ? published.map(({ id }) => id)
            : selected.flatMap((lessonSlug) => lessonsBySlug.get(lessonSlug) ?? []);
        const missing = related.filter((lessonId) => !current?.has(lessonId));
        const activateCalculator =
          slug === 'calculadora-preco-shopee' && resource.destination === null;
        if (!missing.length && !activateCalculator) {
          continue;
        }

        history.push({
          kind: 'resource',
          nodeId: resource.id,
          data: {
            groupTitle: resource.groupTitle,
            title: resource.title,
            description: resource.description,
            buttonLabel: resource.buttonLabel,
            destination: resource.destination,
            relatedLessonIds: current ? [...current] : [],
          },
        });
        if (activateCalculator) {
          await tx
            .update(learningResources)
            .set({ groupTitle: 'Calculadoras', destination: '/sll/recursos/calculadora-shopee' })
            .where(eq(learningResources.id, resource.id));
        }

        for (const lessonId of missing) {
          newLinks.push({ resourceId: resource.id, lessonId });
        }
      }

      if (history.length) {
        await tx.insert(learningNodeHistory).values(history);
      }

      let links = 0;
      for (let offset = 0; offset < newLinks.length; offset += 1_000) {
        const inserted = await tx
          .insert(learningResourceLessons)
          .values(newLinks.slice(offset, offset + 1_000))
          .onConflictDoNothing()
          .returning({ lessonId: learningResourceLessons.lessonId });
        links += inserted.length;
      }

      return { applied: true, resources: created.length, links };
    });
  } finally {
    client.release();
  }
}
