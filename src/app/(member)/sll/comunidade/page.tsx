import type { Metadata } from 'next';
import {
  CommunityFeed,
  type CommunitySearchParams,
} from '@/features/community/components/community-feed';
import { COMMUNITY_TITLE, SLL_COMMUNITY_PATH } from '@/features/community/model';
import { requireCommunityAccess } from '@/features/community/server/access';
import { requireProduct } from '@/features/products/server/access';
import { SllPage } from '@/features/sll/sll-area-shell';

export const metadata: Metadata = { title: `${COMMUNITY_TITLE} · SLL` };

/**
 * O mural da comunidade dentro do SLL: o mesmo conteúdo de `/comunidades`, com o menu do curso
 * à esquerda, para a aluna não sair da área ao conversar.
 */
export default async function SllCommunityPage({
  searchParams,
}: {
  searchParams: Promise<CommunitySearchParams>;
}) {
  const [{ products }, access, params] = await Promise.all([
    requireProduct('sll', SLL_COMMUNITY_PATH),
    requireCommunityAccess(),
    searchParams,
  ]);

  return (
    <SllPage
      hasChoice={products.length > 1}
      title={COMMUNITY_TITLE}
      intro="Publique, curta e comente: troque dúvidas e conquistas com outras alunas."
    >
      <div className="flex w-full max-w-3xl flex-col gap-8">
        <CommunityFeed access={access} searchParams={params} basePath={SLL_COMMUNITY_PATH} />
      </div>
    </SllPage>
  );
}
