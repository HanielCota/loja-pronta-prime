import type { Metadata } from 'next';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { SllCopyEditor } from '@/features/admin/components/sll-copy-editor';
import { requireAdmin } from '@/features/admin/server/access';
import { getSllCopy } from '@/features/sll/server/copy';
import { db } from '@/server/db';

export const metadata: Metadata = { title: 'Textos do SLL · Administração' };

export default async function AdminSllCopyPage() {
  await requireAdmin('/admin/textos');
  const [publishedCopy, drafts, history] = await Promise.all([
    getSllCopy(),
    db.query.learningTextDrafts.findMany(),
    db.query.learningTextHistory.findMany(),
  ]);
  const draftValues = Object.fromEntries(drafts.map((draft) => [draft.key, draft.value]));
  const copy = { ...publishedCopy, ...draftValues };
  return (
    <AdminPage
      title="Textos das páginas"
      intro="Escolha a seção que quer editar. Confira a prévia e publique quando os textos estiverem prontos."
    >
      <SllCopyEditor
        copy={copy}
        draftKeys={drafts.map((draft) => draft.key)}
        historyKeys={history.map((item) => item.key)}
      />
    </AdminPage>
  );
}
