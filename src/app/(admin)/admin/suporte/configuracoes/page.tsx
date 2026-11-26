import type { Metadata } from 'next';
import { requireAdmin } from '@/features/admin/server/access';
import { AdminPage } from '@/features/admin/components/admin-shell';
import { adminCard } from '@/features/admin/components/admin-card';
import { SupportSettingsForm } from '@/features/support/components/settings-form';
import { getSupportPhones } from '@/features/support/server/contacts';
import { cn } from '@/lib/utils';

export const metadata: Metadata = { title: 'Suporte no WhatsApp' };

export default async function SupportSettingsPage() {
  await requireAdmin('/admin/suporte/configuracoes');
  const phones = await getSupportPhones();
  return (
    <AdminPage
      title="Suporte no WhatsApp"
      intro="Atualize os números que aparecem no perfil das alunas e na ajuda para entrar."
    >
      <section
        id="whatsapp"
        aria-labelledby="whatsapp-title"
        className={cn(adminCard, '@container gap-4')}
      >
        <h2 id="whatsapp-title" className="text-headline font-semibold">
          Contatos por assunto
        </h2>
        <SupportSettingsForm phones={phones} />
      </section>
    </AdminPage>
  );
}
