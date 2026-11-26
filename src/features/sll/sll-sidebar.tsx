import { requireProduct } from '@/features/products/server/access';
import { SllSidebarLinks } from './components/sll-sidebar-links';
import { getSllSidebarStages } from './server/catalog';
import { getSllCopy } from './server/copy';
import { getStudentExperience } from './server/experience';

const stageSidebarNames = new Map([
  ['etapa-1', 'Sua Loja No Ar'],
  ['etapa-2', 'Diagnóstico e Plano'],
  ['etapa-3', 'Conhecimento Prático'],
]);

export async function SllSidebar({ variant }: { variant: 'rail' | 'disclosure' }) {
  const { session } = await requireProduct('sll');
  const [stages, copy, experience] = await Promise.all([
    getSllSidebarStages(),
    getSllCopy(),
    getStudentExperience(session.user.id),
  ]);

  return (
    <SllSidebarLinks
      variant={variant}
      copy={copy}
      hasZeCourse={experience.allowed.includes('ze')}
      stages={stages.map((stage, index) => ({
        href: `/sll/metodo/etapa/${stage.id}`,
        label: `Etapa ${index + 1} - ${stageSidebarNames.get(stage.slug) ?? stage.title}`,
        lessonIds: stage.modules.flatMap((module) => module.lessons.map((lesson) => lesson.id)),
      }))}
    />
  );
}
