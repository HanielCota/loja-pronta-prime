import type { Metadata } from 'next';
import {
  CommunityFeed,
  type CommunitySearchParams,
} from '@/features/community/server/community-feed';
import { COMMUNITY_TITLE, ZE_COMMUNITY_PATH } from '@/features/community/model';
import { requireCommunityAccess } from '@/features/community/server/access';
import { ZeCourseShell } from '@/features/ze-mauro/components/course-shell';
import { getZeCourse } from '@/features/ze-mauro/server/catalog';

export const metadata: Metadata = { title: `${COMMUNITY_TITLE} · Curso Zé Mauro` };

/** O mural da comunidade dentro do curso do Zé Mauro, com o menu do curso à esquerda. */
export default async function ZeCommunityPage({
  searchParams,
}: {
  searchParams: Promise<CommunitySearchParams>;
}) {
  const [{ session, products, course, hasPri, preview }, access, params] = await Promise.all([
    getZeCourse(ZE_COMMUNITY_PATH),
    requireCommunityAccess(),
    searchParams,
  ]);

  return (
    <ZeCourseShell
      account={session.user}
      hasChoice={products.length > 1}
      hasStore={products.includes('loja-pronta')}
      hasPri={hasPri}
      preview={preview}
      inCommunity
      stages={course?.stages.flatMap((stage) => stage.modules) ?? []}
      product="Curso Zé Mauro"
      title={COMMUNITY_TITLE}
      intro="Publique, curta e comente: troque dúvidas e conquistas com outras alunas."
    >
      <div className="flex w-full max-w-3xl flex-col gap-8">
        <CommunityFeed access={access} searchParams={params} basePath={ZE_COMMUNITY_PATH} />
      </div>
    </ZeCourseShell>
  );
}
