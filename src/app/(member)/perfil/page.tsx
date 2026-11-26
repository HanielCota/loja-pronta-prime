import type { Metadata } from 'next';
import {
  BookOpenIcon,
  ChevronRightIcon,
  CircleHelpIcon,
  LaptopIcon,
  PaletteIcon,
  ShieldCheckIcon,
  UserRoundIcon,
} from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { getSupportPhones } from '@/features/support/server/contacts';
import {
  AccessGroup,
  AttentionGroup,
  DevicesGroup,
  HelpGroup,
} from '@/features/auth/components/profile-groups';
import { ProfileSettings } from '@/features/auth/components/profile-forms';
import { SignOutRow } from '@/features/auth/components/sign-out-button';
import { getAccountDevices } from '@/features/auth/server/devices';
import { whatsappLink } from '@/features/loja-pronta/whatsapp';
import { greetingName } from '@/features/products/names';
import { AreaShell, panelCard } from '@/features/member/components/area-shell';
import { requireStudent } from '@/features/products/server/access';
import { getAccessValidity } from '@/features/products/server/access-validity';
import { cn } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Seu perfil',
};

/** Account summary, section shortcuts and independently saved settings. */
export default async function ProfilePage() {
  const { session, products } = await requireStudent('/perfil');
  const { user } = session;
  const name = greetingName(user);
  const profileName = user.preferredName?.trim() || user.name;
  const [phones, validity, devices] = await Promise.all([
    getSupportPhones(),
    getAccessValidity(user.id),
    getAccountDevices(user.id, session.session.id),
  ]);
  const sections = [
    { id: 'perfil-acessos', label: 'Acessos', Icon: BookOpenIcon, visible: products.length > 0 },
    { id: 'perfil-conta', label: 'Sua conta', Icon: UserRoundIcon },
    { id: 'perfil-seguranca', label: 'Segurança', Icon: ShieldCheckIcon },
    { id: 'perfil-aparelhos', label: 'Aparelhos', Icon: LaptopIcon, visible: devices.length > 0 },
    { id: 'perfil-aparencia', label: 'Aparência', Icon: PaletteIcon },
    { id: 'suporte', label: 'Suporte', Icon: CircleHelpIcon },
  ];

  return (
    // O voltar sempre aparece: o início leva pra área certa, mesmo de quem tem um produto só.
    <AreaShell
      account={user}
      hasChoice
      title="Seu perfil"
      header={
        <div className={cn(panelCard, 'mt-2 flex-row items-center gap-4 p-5 sm:gap-5 sm:p-6')}>
          {/* A mesma foto (ou iniciais) do canto do topo. */}
          <Avatar name={profileName} image={user.image} className="size-16 text-title sm:size-20" />
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-title font-semibold text-balance wrap-anywhere sm:text-title-lg">
              {name || 'Seu perfil'}
            </h1>
            <p className="text-body wrap-anywhere text-muted-foreground">{user.email}</p>
          </div>
        </div>
      }
    >
      {/* Antes de tudo, só quando há algo a fazer (o aviso da conta Apple). */}
      <AttentionGroup
        products={products}
        validity={validity.byProduct}
        now={validity.checkedAt}
        phones={phones}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-6">
        <nav
          aria-label="Seções do perfil"
          className={cn(panelCard, '@container p-3 sm:p-3 lg:sticky lg:top-24')}
        >
          <ul className="grid gap-1 @min-[16rem]:grid-cols-2 @min-[34rem]:grid-cols-3">
            {sections
              .filter(({ visible }) => visible !== false)
              .map(({ id, label, Icon }) => (
                <li key={id} className="min-w-0">
                  <a
                    href={`#${id}`}
                    className="flex min-h-11 items-center gap-2 rounded-2xl px-2 py-2 text-sm font-semibold text-link outline-none hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:px-3"
                  >
                    <Icon aria-hidden="true" className="size-5 shrink-0" />
                    <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
                    <ChevronRightIcon
                      aria-hidden="true"
                      className="hidden size-4 shrink-0 lg:block rtl:rotate-180"
                    />
                  </a>
                </li>
              ))}
          </ul>
        </nav>
        <div className="flex min-w-0 flex-col gap-4 sm:gap-6">
          <AccessGroup products={products} validity={validity.byProduct} now={validity.checkedAt} />
          <ProfileSettings
            name={profileName}
            email={user.email}
            image={user.image}
            devices={<DevicesGroup devices={devices} />}
            emailHelp={
              phones.technical ? (
                <>
                  Pra trocar o email,{' '}
                  <a
                    href={whatsappLink(
                      phones.technical,
                      'Oi! Quero trocar o email da minha conta.',
                    )}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-link underline underline-offset-4"
                  >
                    fale com o suporte no WhatsApp
                    <span className="sr-only"> (abre em outra aba)</span>
                  </a>
                  .
                </>
              ) : (
                <>Ajuda pra trocar o email pelo WhatsApp: em breve.</>
              )
            }
          />
          <HelpGroup phones={phones} />
          <SignOutRow />
        </div>
      </div>
    </AreaShell>
  );
}
