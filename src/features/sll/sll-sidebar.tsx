import { requireProduct } from '@/features/products/server/access';
import { SllSidebarLinks } from './components/sll-sidebar-links';
import { getFirstSllPublishedTrack, getSllSidebarStages } from './server/catalog';
import { getSllCopy } from './server/copy';
import { getSllPlanIntake } from './server/plan';
import { getStudentExperience } from './server/experience';
import { hasSllResourceAccess } from './server/resource-access';
import { hasSllNewArea } from './server/new-area';
import { SllNewSidebarLinks } from './components/sll-new-sidebar-links';

const stageSidebarNames = new Map([
  ['etapa-1', 'Sua Loja No Ar'],
  ['etapa-2', 'Diagnóstico e Plano'],
  ['etapa-3', 'Conhecimento Prático'],
]);

export async function SllSidebar({ variant }: { variant: 'rail' | 'disclosure' }) {
  const { session, products } = await requireProduct('sll');
  if (await hasSllNewArea()) {
    const [experience, hasResources] = await Promise.all([
      getStudentExperience(session.user.id),
      hasSllResourceAccess(session.user.id),
    ]);
    return (
      <SllNewSidebarLinks
        variant={variant}
        hasZeCourse={experience.allowed.includes('ze')}
        hasStore={products.includes('loja-pronta')}
        hasResources={hasResources}
      />
    );
  }
  const [stages, copy, experience, method, hasResources, planIntake] = await Promise.all([
    getSllSidebarStages(),
    getSllCopy(),
    getStudentExperience(session.user.id),
    getFirstSllPublishedTrack('method'),
    hasSllResourceAccess(session.user.id),
    // O pedido do plano (loja nova ou com histórico) sempre grava esta resposta.
    getSllPlanIntake(session.user.id),
  ]);
  // Como no vídeo de boas-vindas: a etapa que ainda não abriu aparece com cadeado no menu. Quem
  // trava é a primeira etapa pendente, a mesma regra dos cartões do Método.
  const methodStages = method?.stages ?? [];
  const blockingIndex = methodStages.findIndex(
    (stage) => (stage.access?.totalCount ?? 0) > 0 && !stage.access?.isComplete,
  );
  const lockHints = new Map(
    methodStages
      .filter((stage) => stage.access && !stage.access.isUnlocked)
      .map((stage) => [
        stage.id,
        blockingIndex >= 0
          ? `Conclua a Etapa ${blockingIndex + 1} para desbloquear`
          : 'Conclua a etapa anterior para desbloquear',
      ]),
  );

  return (
    <SllSidebarLinks
      variant={variant}
      copy={copy}
      hasZeCourse={experience.allowed.includes('ze')}
      hasStore={products.includes('loja-pronta')}
      hasResources={hasResources}
      hasPlan={planIntake !== null}
      stages={stages.map((stage, index) => ({
        href: `/sll/metodo/etapa/${stage.id}`,
        label: `Etapa ${index + 1} - ${stageSidebarNames.get(stage.slug) ?? stage.title}`,
        lessonIds: stage.modules.flatMap((module) => module.lessons.map((lesson) => lesson.id)),
        lockHint: lockHints.get(stage.id),
      }))}
    />
  );
}
