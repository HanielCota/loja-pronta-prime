import type { Metadata } from 'next';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { StoreTemplateForm } from '@/features/loja-pronta/components/store-template-form';
import { saveStoreTemplate } from '@/features/loja-pronta/server/store-template-actions';
import { STORE_TEMPLATES_PATH } from '@/features/loja-pronta/store-templates';
import { requireStaff } from '@/features/staff/server/staff-guard';

export const metadata: Metadata = { title: 'Novo modelo de loja' };

export default async function NewStoreTemplatePage() {
  await requireStaff(`${STORE_TEMPLATES_PATH}/novo`, 'stores.deliver');

  return (
    <AdminPage
      title="Novo modelo de loja"
      intro="Primeiro a loja e o logo. Depois você escolhe os produtos na SellBridge."
      backLink={{ href: STORE_TEMPLATES_PATH, label: 'Modelos de loja' }}
    >
      <StoreTemplateForm
        saveAction={saveStoreTemplate}
        initial={{
          niche: '',
          storeName: '',
          description: '',
          logoStyle: '',
          logoColor: '',
          logoFeelings: [],
          discountPercent: '',
        }}
      />
    </AdminPage>
  );
}
