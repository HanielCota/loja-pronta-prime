import type { Metadata } from 'next';
import { asc, eq, isNull } from 'drizzle-orm';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { SllBannerList } from '@/features/admin/components/sll-banner-list';
import { requireAdmin } from '@/features/admin/server/access';
import { getParam, type SearchParams } from '@/lib/search-params';
import { storageKeyVersion } from '@/lib/storage-version';
import { db } from '@/server/db';
import { learningBanners, learningNodeDrafts, learningNodeHistory } from '@/server/db/schema';

export const metadata: Metadata = { title: 'Banners do SLL · Administração' };

const imageMessages = new Map([
  ['200', 'Imagem do rascunho salva. Publique o banner quando estiver pronto.'],
  ['400', 'Confira o arquivo e a descrição. Envie uma imagem PNG, JPG ou WebP.'],
  ['404', 'Este banner não está disponível.'],
  ['409', 'O banner mudou. Atualize a página e tente de novo.'],
  ['413', 'O arquivo é grande demais. O limite é 20 MB.'],
  ['500', 'Não consegui guardar a imagem agora. Tente de novo.'],
]);

export default async function AdminBannersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireAdmin('/admin/banners');
  const [banners, drafts, history, query] = await Promise.all([
    db.query.learningBanners.findMany({
      columns: {
        id: true,
        label: true,
        title: true,
        description: true,
        buttonLabel: true,
        destination: true,
        imageAlt: true,
        imageStorageKey: true,
        position: true,
        status: true,
      },
      where: isNull(learningBanners.archivedAt),
      orderBy: [asc(learningBanners.position), asc(learningBanners.id)],
    }),
    db.query.learningNodeDrafts.findMany({ where: eq(learningNodeDrafts.kind, 'banner') }),
    db.query.learningNodeHistory.findMany({ where: eq(learningNodeHistory.kind, 'banner') }),
    searchParams,
  ]);
  const draftsById = new Map(drafts.map((draft) => [draft.nodeId, draft.data]));
  const historyIds = new Set(history.map((item) => item.nodeId));
  const selectedId = getParam(query.banner);
  const uploadStatus = getParam(query.imagem) ?? '';
  const feedback = imageMessages.get(uploadStatus);

  return (
    <AdminPage
      title="Banners do painel"
      intro="Crie ou escolha um banner, envie uma imagem e publique quando estiver pronto para mostrar às alunas do SLL."
    >
      <section aria-label="Banners em ordem">
        {feedback && !banners.some((banner) => banner.id === selectedId) ? (
          <p role="alert" className="mb-4 text-body text-destructive">
            {feedback}
          </p>
        ) : null}
        <SllBannerList
          selectedId={selectedId}
          imageFeedback={feedback ? { text: feedback, error: uploadStatus !== '200' } : undefined}
          banners={banners.map(({ imageStorageKey, ...banner }) => {
            const draft = draftsById.get(banner.id);
            const { imageStorageKey: draftKey, ...draftFields } = draft ?? {};
            const key = draftKey === undefined ? imageStorageKey : draftKey;

            return {
              ...banner,
              draft: draft ? draftFields : null,
              hasHistory: historyIds.has(banner.id),
              imageVersion: key ? storageKeyVersion(key) : null,
            };
          })}
        />
      </section>
    </AdminPage>
  );
}
