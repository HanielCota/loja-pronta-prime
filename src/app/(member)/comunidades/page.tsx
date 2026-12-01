import type { Metadata } from 'next';
import { MessagesSquare } from 'lucide-react';
import {
  CommunityFeed,
  type CommunitySearchParams,
} from '@/features/community/components/community-feed';
import { COMMUNITY_PATH, COMMUNITY_TITLE } from '@/features/community/model';
import { requireCommunityAccess } from '@/features/community/server/access';
import { AreaShell } from '@/features/member/components/area-shell';
import { MemberSidebar } from '@/features/member/components/member-sidebar';
import { PRODUCTS, ZE_MAURO_PRODUCT } from '@/features/products/catalog';
import { getStudentExperience } from '@/features/sll/server/experience';

export const metadata: Metadata = { title: COMMUNITY_TITLE };

export default async function CommunitiesPage({
  searchParams,
}: {
  searchParams: Promise<CommunitySearchParams>;
}) {
  const [access, params] = await Promise.all([requireCommunityAccess(), searchParams]);
  const { session, products, canModerate } = access;
  const experience = products.includes('sll') ? await getStudentExperience(session.user.id) : null;
  const course = experience?.expert === 'ze' ? ZE_MAURO_PRODUCT : PRODUCTS.sll;

  return (
    <AreaShell
      account={session.user}
      hasChoice={false}
      narrow
      memberNavigation={
        <MemberSidebar
          current="community"
          hasStore={products.includes('loja-pronta')}
          course={experience ? course : undefined}
          canModerate={canModerate}
        />
      }
      title={COMMUNITY_TITLE}
      header={
        <div className="rounded-card bg-primary-soft p-5 sm:p-7 forced-colors:border forced-colors:border-[CanvasText]">
          <div className="flex items-start gap-4 sm:items-center">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-card text-link sm:size-14">
              <MessagesSquare aria-hidden="true" className="size-6 sm:size-7" />
            </span>
            <div className="flex min-w-0 flex-col gap-2">
              <h1 className="text-title font-semibold wrap-anywhere sm:text-title-lg">
                {COMMUNITY_TITLE}
              </h1>
              <p className="max-w-[52ch] text-body text-pretty text-muted-foreground">
                Publique, curta e comente: troque dúvidas e conquistas com outras alunas.
              </p>
            </div>
          </div>
        </div>
      }
    >
      <CommunityFeed access={access} searchParams={params} basePath={COMMUNITY_PATH} />
    </AreaShell>
  );
}
